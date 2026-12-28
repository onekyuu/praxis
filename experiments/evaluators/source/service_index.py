"""只检查传入文本。交付目录不在解释器的搜索路径中。"""

import ast
import json
import sys
import tomllib
from pathlib import PurePosixPath

ROUTES = {"get", "post", "put", "delete", "patch", "route", "api_route", "websocket"}
REGISTRATIONS = {"path", "re_path", "add_url_rule", "add_api_route", "include_router"}


def module_name(file):
    path = PurePosixPath(file).with_suffix("")
    if path.name == "__init__":
        path = path.parent
    return ".".join(path.parts)


def imports(tree, file, modules, index):
    bindings = {}
    for node in ast.walk(tree):
        if not isinstance(node, (ast.Import, ast.ImportFrom)):
            continue
        base = ""
        relative = isinstance(node, ast.ImportFrom) and node.level > 0
        if isinstance(node, ast.ImportFrom):
            base = node.module or ""
            if relative:
                package = PurePosixPath(file).parts[: -node.level]
                if not package:
                    index["gaps"].append(
                        dict(file=file, line=node.lineno, reason="相对导入超出包范围")
                    )
                    continue
                base = ".".join([*package, base]).rstrip(".")
        for alias in node.names:
            name = ".".join(filter(None, [base, alias.name]))
            item = dict(file=file, line=node.lineno, specifier=name)
            index["imports"].append(item)
            target = modules.get(name) or modules.get(base)
            if target:
                item["target"] = target
            else:
                item["reason"] = "外部依赖或模块缺失，未加载"
            if alias.name == "*" or (relative and not target):
                index["gaps"].append(
                    dict(file=file, line=node.lineno, reason="无法确认导入 " + name)
                )
            if node in tree.body:
                if isinstance(node, ast.Import) and not alias.asname:
                    name = name.split(".")[0]
                bindings[alias.asname or alias.name.split(".")[0]] = name
    return bindings


def inspect_module(file, tree, modules, definitions, index):
    bindings = imports(tree, file, modules, index)
    # 同名局部变量和参数会遮蔽模块绑定，不将它们当成已确认的调用。
    shadowed = set()
    for scope in ast.walk(tree):
        if isinstance(scope, (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda)):
            local = {
                node.id
                for node in ast.walk(scope)
                if isinstance(node, ast.Name) and isinstance(node.ctx, ast.Store)
            }
            local.update(
                node.arg for node in ast.walk(scope) if isinstance(node, ast.arg)
            )
            shadowed.update(
                node
                for node in ast.walk(scope)
                if isinstance(node, ast.Name) and node.id in local
            )

    def record(field, node, **values):
        index[field].append(dict(file=file, line=node.lineno, **values))

    def resolve(node):
        name = ast.unparse(node)
        root, _, rest = name.partition(".")
        while isinstance(node, ast.Attribute):
            node = node.value
        if node in shadowed:
            if root in bindings:
                record("gaps", node, reason="同名局部绑定遮蔽导入 " + root)
            return None
        qualified = bindings.get(root, module_name(file) + "." + root)
        return definitions.get(qualified + ("." + rest if rest else ""))

    for node in ast.walk(tree):
        if isinstance(node, (ast.With, ast.AsyncWith)):
            for item in node.items:
                record(
                    "resources",
                    node,
                    kind=type(node).__name__,
                    name=ast.unparse(item.context_expr),
                )
        elif isinstance(node, (ast.Try, ast.TryStar)) and node.finalbody:
            record("resources", node.finalbody[0], kind="finally")
        elif isinstance(node, (ast.Raise, ast.ExceptHandler)):
            expr = node.exc if isinstance(node, ast.Raise) else node.type
            record(
                "errors",
                node,
                kind=type(node).__name__,
                name=ast.unparse(expr) if expr else None,
            )
        elif isinstance(node, ast.Call):
            name = ast.unparse(node.func)
            method = name.rsplit(".", 1)[-1]
            target = resolve(node.func)
            if target:
                record("references", node, name=name, kind="call", definition=target)
            if method in {"__import__", "import_module", "getattr", "exec", "eval"}:
                record("gaps", node, reason="动态入口未解析 " + name)
            if method in {"register", "add_route", "register_blueprint", "include"}:
                record("gaps", node, reason="注册约定未解析 " + name)
            if method in REGISTRATIONS:
                path = node.args[0] if node.args else None
                handler = node.args[1] if len(node.args) > 1 else None
                if method == "include_router":
                    handler = path
                    path = next(
                        (kw.value for kw in node.keywords if kw.arg == "prefix"), None
                    )
                register(file, node, name, path, handler, index)
                if handler and (target := resolve(handler)):
                    record(
                        "references",
                        node,
                        name=ast.unparse(handler),
                        kind="route",
                        definition=target,
                    )
                elif isinstance(handler, (ast.Name, ast.Attribute)):
                    record(
                        "gaps", node, reason="未定位路由目标 " + ast.unparse(handler)
                    )
        elif isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            for decorator in node.decorator_list:
                if not isinstance(decorator, ast.Call):
                    continue
                name = ast.unparse(decorator.func)
                if name.rsplit(".", 1)[-1] in ROUTES:
                    path = decorator.args[0] if decorator.args else None
                    register(file, decorator, name, path, ast.Name(id=node.name), index)


def register(file, node, name, path, handler, index):
    site = dict(file=file, line=node.lineno)
    literal = isinstance(path, ast.Constant) and isinstance(path.value, str)
    prefix_optional = name.endswith("include_router") and path is None
    if not (literal or prefix_optional) or not isinstance(
        handler, (ast.Name, ast.Attribute)
    ):
        index["gaps"].append(dict(**site, reason="动态路由或处理器未解析 " + name))
    index["routes"].append(
        dict(
            **site,
            name=name,
            path=path.value if literal else None,
            handler=ast.unparse(handler) if handler else None,
        )
    )


def main():
    trees = {}
    modules = {}
    definitions = {}
    index = {
        key: []
        for key in [
            "files",
            "imports",
            "definitions",
            "references",
            "gaps",
            "routes",
            "resources",
            "errors",
            "manifests",
        ]
    }
    index["version"] = sys.version.split()[0]
    for file, source in json.load(sys.stdin):
        try:
            if file.endswith(".toml"):
                doc = tomllib.loads(source)
                project = doc.get("project", {})
                if not isinstance(project, dict):
                    raise ValueError("project 必须是表")
                scripts = project.get("scripts", {})
                requires = project.get("requires-python")
                if not isinstance(scripts, dict) or not all(
                    isinstance(v, str) for v in scripts.values()
                ):
                    raise ValueError("project.scripts 必须是字符串映射")
                if requires is not None and not isinstance(requires, str):
                    raise ValueError("requires-python 必须是字符串")
                index["manifests"].append(
                    dict(
                        file=file,
                        requiresPython=requires,
                        scripts=scripts,
                    )
                )
            else:
                tree = ast.parse(source, filename=file)
                trees[file] = tree
                module = module_name(file)
                modules[module] = file
                for node in tree.body:
                    if isinstance(
                        node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)
                    ):
                        kind = "class" if isinstance(node, ast.ClassDef) else "function"
                        name = node.name
                    elif (
                        isinstance(node, ast.Assign)
                        and len(node.targets) == 1
                        and isinstance(node.targets[0], ast.Name)
                    ):
                        kind = "variable"
                        name = node.targets[0].id
                    else:
                        continue
                    definition = dict(file=file, name=name, line=node.lineno)
                    definitions[module + "." + name] = definition
                    index["definitions"].append(
                        dict(**definition, kind=kind, endLine=node.end_lineno)
                    )
        except (SyntaxError, ValueError, RecursionError) as error:
            reason = str(error)
            index["gaps"].append(
                dict(file=file, line=getattr(error, "lineno", 1) or 1, reason=reason)
            )
            index["files"].append(dict(file=file, status="unknown", reason=reason))
        else:
            index["files"].append(dict(file=file, status="parsed"))
    for table in (modules, definitions):
        for name, value in list(table.items()):
            if name.startswith("src.") and name[4:] not in table:
                table[name[4:]] = value
    for file, tree in trees.items():
        inspect_module(file, tree, modules, definitions, index)
    json.dump(index, sys.stdout, ensure_ascii=False)


if __name__ == "__main__":
    main()
