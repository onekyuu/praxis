//! 仓库出库清单。

pub mod inspection;
mod rows;

use std::fs;
use std::io;
use std::io::Write;
use std::path::Path;

#[derive(Debug)]
pub enum Error {
    Io(io::Error),
    InvalidStation,
    InvalidRow(usize),
}

#[derive(Clone)]
pub struct Station(String);

#[derive(Clone)]
pub struct Batch {
    station: Station,
    rows: Vec<rows::Scan>,
}

pub fn read_station(path: Option<&Path>) -> Result<Station, Error> {
    let Some(path) = path else {
        return Ok(Station("LOCAL".into()));
    };
    let text = fs::read_to_string(path).map_err(|_| Error::InvalidStation)?;
    let mut lines = text.lines();
    let code = lines
        .next()
        .and_then(|line| line.strip_prefix("station="))
        .filter(|code| rows::is_code(code))
        .ok_or(Error::InvalidStation)?;
    if lines.next().is_some() {
        return Err(Error::InvalidStation);
    }
    Ok(Station(code.to_owned()))
}

pub fn import(station: Station, input: &str) -> Result<Batch, Error> {
    let mut rows = Vec::new();
    for (index, line) in input.lines().enumerate() {
        if !line.is_empty() {
            rows.push(rows::parse(line).ok_or(Error::InvalidRow(index + 1))?);
        }
    }
    Ok(Batch { station, rows })
}

pub fn inspection_count(batch: &Batch) -> usize {
    const REVIEW_THRESHOLD: u16 = 12;
    batch
        .rows
        .iter()
        .filter(|row| row.units >= REVIEW_THRESHOLD || row.bin.starts_with('X'))
        .count()
}

pub fn preview(batch: Batch) -> String {
    let mut text = String::from("station,bin,units,inspect\n");
    for row in batch.rows {
        let inspect = inspection::requires_check(&row.bin, row.units);
        text.push_str(&format!(
            "{},{},{},{inspect}\n",
            batch.station.0, row.bin, row.units
        ));
    }
    text
}

pub fn save(batch: &Batch, destination: &Path) -> Result<(), Error> {
    let text = preview(batch.clone());
    let mut file = fs::File::create_new(destination).map_err(Error::Io)?;
    file.write_all(text.as_bytes()).map_err(Error::Io)
}
