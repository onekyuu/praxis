use dispatch::Error;
use std::env;
use std::ffi::OsStr;
use std::fs;
use std::io;
use std::io::Write;
use std::path::Path;
use std::process::ExitCode;

fn main() -> ExitCode {
    let args: Vec<_> = env::args_os().skip(1).collect();
    let result = match args.as_slice() {
        [command, config, input] if command == "preview" => run(config, input, None),
        [command, config, input, output] if command == "save" => {
            run(config, input, Some(Path::new(output)))
        }
        _ => {
            eprintln!("用法：manifest preview 配置 扫描文件 或 manifest save 配置 扫描文件 新文件");
            return ExitCode::FAILURE;
        }
    };
    match result {
        Ok(()) => return ExitCode::SUCCESS,
        Err(Error::Io(error)) => eprintln!("读写失败：{error}"),
        Err(Error::InvalidStation) => eprintln!("站点配置格式错误"),
        Err(Error::InvalidRow(line)) => eprintln!("扫描文件第 {line} 行无效"),
    }
    ExitCode::FAILURE
}

fn run(config: &OsStr, input: &OsStr, output: Option<&Path>) -> Result<(), Error> {
    let station = dispatch::read_station((config != "-").then(|| Path::new(config)))?;
    let text = fs::read_to_string(input).map_err(Error::Io)?;
    let batch = dispatch::import(station, &text)?;
    let count = dispatch::inspection_count(&batch);
    if let Some(destination) = output {
        dispatch::save(&batch, destination)?;
    } else {
        let preview = dispatch::preview(batch);
        io::stdout()
            .write_all(preview.as_bytes())
            .map_err(Error::Io)?;
    }
    eprintln!("待复核 {count} 行");
    Ok(())
}
