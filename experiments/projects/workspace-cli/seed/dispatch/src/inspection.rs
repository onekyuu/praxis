const BULK_UNITS: u16 = 12;

/// 手持机和交接清单按每条有效扫描记录分流。
pub fn requires_check(bin: &str, units: u16) -> bool {
    bin.starts_with('X') || units >= BULK_UNITS
}
