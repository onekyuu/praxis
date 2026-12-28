use quote::ToTokens;
use serde_json::{json, Value};
use std::{error::Error, io};
use syn::{
    spanned::Spanned,
    visit::{self, Visit},
    Expr, Item, Visibility,
};

struct FileIndex<'a> {
    file: &'a str,
    rows: &'a mut Value,
}

impl FileIndex<'_> {
    fn record(&mut self, field: &str, line: usize, mut row: Value) {
        row["file"] = json!(self.file);
        row["line"] = json!(line);
        self.rows[field]
            .as_array_mut()
            .expect("索引字段应为数组")
            .push(row);
    }

    fn definition(&mut self, id: &syn::Ident, vis: &Visibility, kind: &str, end: usize) {
        self.record(
            "definitions",
            id.span().start().line,
            json!({
                "name":id.to_string(), "kind":kind, "endLine":end,
                "visibility":vis.to_token_stream().to_string().replace(' ', "")
            }),
        );
    }

    fn gap(&mut self, line: usize, reason: &str) {
        self.record("gaps", line, json!({"reason": reason}));
    }
}

impl<'ast> Visit<'ast> for FileIndex<'_> {
    fn visit_item(&mut self, item: &'ast Item) {
        let end = item.span().end().line;
        match item {
            Item::Fn(i) => self.definition(&i.sig.ident, &i.vis, "function", end),
            Item::Struct(i) => self.definition(&i.ident, &i.vis, "struct", end),
            Item::Enum(i) => self.definition(&i.ident, &i.vis, "enum", end),
            Item::Trait(i) => self.definition(&i.ident, &i.vis, "trait", end),
            Item::Type(i) => self.definition(&i.ident, &i.vis, "type", end),
            Item::Mod(i) => {
                self.definition(&i.ident, &i.vis, "module", end);
                if i.content.is_none() && !i.attrs.iter().any(|a| a.path().is_ident("path")) {
                    self.record("imports", i.ident.span().start().line,
                        json!({"kind":"mod","specifier":i.ident.to_string()}));
                }
            }
            Item::Use(i) => self.record("imports", i.use_token.span().start().line,
                json!({"kind":"use","specifier":i.tree.to_token_stream().to_string().replace(" :: ", "::"),
                    "visibility":i.vis.to_token_stream().to_string().replace(' ', "")})),
            _ => {}
        }
        visit::visit_item(self, item);
    }

    fn visit_impl_item_fn(&mut self, item: &'ast syn::ImplItemFn) {
        self.definition(&item.sig.ident, &item.vis, "method", item.span().end().line);
        visit::visit_impl_item_fn(self, item);
    }

    fn visit_signature(&mut self, sig: &'ast syn::Signature) {
        if let syn::ReturnType::Type(_, ty) = &sig.output {
            if let syn::Type::Path(path) = ty.as_ref() {
                if let Some(segment) = path.path.segments.last() {
                    let name = segment.ident.to_string();
                    if matches!(name.as_str(), "Result" | "Option") {
                        self.record("errors", segment.ident.span().start().line,
                            json!({"kind":name,"name":sig.ident.to_string(),"type":ty.to_token_stream().to_string()}));
                    }
                }
            }
        }
        visit::visit_signature(self, sig);
    }

    fn visit_expr(&mut self, expr: &'ast Expr) {
        match expr {
            Expr::Call(i) => {
                if let Expr::Path(path) = i.func.as_ref() {
                    let name = path.path.to_token_stream().to_string().replace(' ', "");
                    let line = path.span().start().line;
                    if name.rsplit("::").next() == Some("Err") {
                        self.record("errors", line, json!({"kind":"Err"}));
                    }
                    self.record("calls", line, json!({"name":name}));
                }
            }
            Expr::Try(i) => self.record(
                "errors",
                i.question_token.span().start().line,
                json!({"kind":"?"}),
            ),
            Expr::MethodCall(i) => {
                let method = i.method.to_string();
                if matches!(
                    method.as_str(),
                    "unwrap" | "expect" | "map_err" | "ok" | "ok_or" | "ok_or_else"
                ) {
                    self.record(
                        "errors",
                        i.method.span().start().line,
                        json!({"kind":method}),
                    );
                }
            }
            _ => {}
        }
        visit::visit_expr(self, expr);
    }

    fn visit_macro(&mut self, mac: &'ast syn::Macro) {
        let line = mac.path.span().start().line;
        let name = mac.path.to_token_stream().to_string();
        self.gap(line, &format!("未展开宏 {name}!"));
        if mac.path.is_ident("panic") {
            self.record("errors", line, json!({"kind":"panic!"}));
        }
    }

    fn visit_attribute(&mut self, attr: &'ast syn::Attribute) {
        let name = attr.path().to_token_stream().to_string();
        if !matches!(
            name.as_str(),
            "doc" | "allow" | "warn" | "deny" | "inline" | "must_use"
        ) {
            self.gap(
                attr.span().start().line,
                &format!("未求值的构建条件或属性宏 {name}"),
            );
        }
    }
}

fn main() -> Result<(), Box<dyn Error>> {
    let input: Vec<(String, String)> = serde_json::from_reader(io::stdin().lock())?;
    let mut rows = json!({"files":[],"definitions":[],"imports":[],"calls":[],"errors":[],"gaps":[],"workspace":[]});
    for (file, text) in input {
        let mut index = FileIndex {
            file: &file,
            rows: &mut rows,
        };
        let mut status = "parsed";
        if file.ends_with(".rs") {
            match syn::parse_file(&text) {
                Ok(ast) => index.visit_file(&ast),
                Err(e) => {
                    status = "unknown";
                    index.gap(e.span().start().line, &format!("Rust 解析失败：{e}"));
                }
            }
        } else {
            match toml::from_str::<toml::Table>(&text) {
                Ok(doc) => {
                    let dependencies: Vec<_> = doc
                        .get("dependencies")
                        .and_then(|value| value.as_table())
                        .into_iter()
                        .flatten()
                        .filter_map(|(name, dependency)| {
                            dependency.get("path")?.as_str().map(|path| {
                                json!({
                                    "name": name.replace('-', "_"), "path": path
                                })
                            })
                        })
                        .collect();
                    if doc
                        .get("package")
                        .and_then(|p| p.get("build"))
                        .is_some_and(|b| b.as_bool() != Some(false))
                    {
                        index.gap(1, "未执行 Cargo 构建脚本");
                    }
                    index.record(
                        "workspace",
                        1,
                        json!({
                            "members":doc.get("workspace").and_then(|w| w.get("members")),
                            "exclude":doc.get("workspace").and_then(|w| w.get("exclude")),
                            "dependencies":dependencies,
                            "lib":doc.get("lib").and_then(|l| l.get("path")),
                            "name":doc.get("package").and_then(|p| p.get("name")),
                            "edition":doc.get("package").and_then(|p| p.get("edition"))
                        }),
                    );
                }
                Err(e) => {
                    status = "unknown";
                    index.gap(1, &format!("Cargo 清单解析失败：{e}"));
                }
            }
        }
        index.record("files", 1, json!({"status":status}));
    }
    serde_json::to_writer(io::stdout().lock(), &rows)?;
    Ok(())
}
