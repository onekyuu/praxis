#[derive(Clone)]
pub(super) struct Scan {
    pub bin: String,
    pub units: u16,
}

pub(super) fn parse(line: &str) -> Option<Scan> {
    let (bin, count) = line.split_once('|')?;
    if !is_code(bin) || !count.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let units = count.parse().ok()?;
    if units == 0 {
        return None;
    }
    Some(Scan {
        bin: bin.to_owned(),
        units,
    })
}

pub(super) fn is_code(code: &str) -> bool {
    !code.is_empty()
        && code
            .bytes()
            .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
}
