use dispatch::Error;
use std::env;
use std::fs;
use std::io::ErrorKind;
use std::process;

#[test]
fn preview_then_save_after_input_is_released() {
    let batch = {
        let input = String::from("A|0003\r\nA|65535");
        let station = dispatch::read_station(None).unwrap();
        dispatch::import(station, &input).unwrap()
    };
    let expected = "station,bin,units,inspect\nLOCAL,A,3,false\nLOCAL,A,65535,true\n";
    assert_eq!(dispatch::inspection_count(&batch), 1);
    assert_eq!(dispatch::preview(batch.clone()), expected);

    let directory = env::temp_dir().join(format!("dispatch-{}", process::id()));
    fs::create_dir(&directory).unwrap();
    let path = directory.join("new.csv");
    dispatch::save(&batch, &path).unwrap();
    assert_eq!(fs::read_to_string(&path).unwrap(), expected);
    fs::write(&path, "已确认").unwrap();
    assert!(matches!(
        dispatch::save(&batch, &path),
        Err(Error::Io(error)) if error.kind() == ErrorKind::AlreadyExists
    ));
    assert_eq!(fs::read_to_string(&path).unwrap(), "已确认");
    fs::remove_file(path).unwrap();
    fs::remove_dir(directory).unwrap();
}

#[test]
fn inspection_at_the_batch_threshold() {
    for (bin, units) in [("A", 11), ("A", 12), ("X5", 1)] {
        let station = dispatch::read_station(None).unwrap();
        let input = format!("{bin}|{units}");
        let batch = dispatch::import(station, &input).unwrap();
        let inspect = dispatch::inspection::requires_check(bin, units);
        let expected = format!("station,bin,units,inspect\nLOCAL,{bin},{units},{inspect}\n");
        assert_eq!(dispatch::preview(batch), expected);
    }
}

#[test]
fn invalid_scans_keep_the_physical_line_number() {
    for bad in ["|1", "bin|1", "A|0", "A|+1", "A|65536", "A|2|3"] {
        let station = dispatch::read_station(None).unwrap();
        let input = format!("A|1\n\n{bad}\nB|0");
        assert!(matches!(
            dispatch::import(station, &input),
            Err(Error::InvalidRow(3))
        ));
    }
}
