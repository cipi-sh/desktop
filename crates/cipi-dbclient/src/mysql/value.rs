use std::fmt::Write as _;

use mysql_async::consts::{ColumnFlags, ColumnType};
use mysql_async::{Column as MysqlColumn, Row as MysqlRow, Value as MysqlValue};

use crate::value::{Column, Kind, Row, Value};

/// The character set of what is not text.
const BINARY: u16 = 63;

/// A value for a placeholder. Text is right for every type: the server turns a
/// constant into the type of the column it meets.
pub(super) fn to_param(value: &Value) -> MysqlValue {
    match value {
        Value::Null => MysqlValue::NULL,
        Value::Int(n) => MysqlValue::Int(*n),
        Value::Real(n) => MysqlValue::Double(*n),
        Value::Text(text) => MysqlValue::Bytes(text.clone().into_bytes()),
        Value::Bytes(bytes) => MysqlValue::Bytes(bytes.clone()),
    }
}

/// A column as the rest of the crate sees it.
pub(super) fn describe(column: &MysqlColumn) -> Column {
    use ColumnType as T;
    let binary = column.character_set() == BINARY;
    let unsigned = column.flags().contains(ColumnFlags::UNSIGNED_FLAG);
    let (name, kind) = match column.column_type() {
        T::MYSQL_TYPE_TINY => ("tinyint", Kind::Integer),
        T::MYSQL_TYPE_SHORT => ("smallint", Kind::Integer),
        T::MYSQL_TYPE_INT24 => ("mediumint", Kind::Integer),
        T::MYSQL_TYPE_LONG => ("int", Kind::Integer),
        T::MYSQL_TYPE_LONGLONG => ("bigint", Kind::Integer),
        T::MYSQL_TYPE_YEAR => ("year", Kind::Integer),
        T::MYSQL_TYPE_DECIMAL | T::MYSQL_TYPE_NEWDECIMAL => ("decimal", Kind::Number),
        T::MYSQL_TYPE_FLOAT => ("float", Kind::Number),
        T::MYSQL_TYPE_DOUBLE => ("double", Kind::Number),
        T::MYSQL_TYPE_DATE | T::MYSQL_TYPE_NEWDATE => ("date", Kind::Time),
        T::MYSQL_TYPE_DATETIME | T::MYSQL_TYPE_DATETIME2 => ("datetime", Kind::Time),
        T::MYSQL_TYPE_TIMESTAMP | T::MYSQL_TYPE_TIMESTAMP2 => ("timestamp", Kind::Time),
        T::MYSQL_TYPE_TIME | T::MYSQL_TYPE_TIME2 => ("time", Kind::Time),
        T::MYSQL_TYPE_JSON => ("json", Kind::Json),
        T::MYSQL_TYPE_BIT => ("bit", Kind::Binary),
        T::MYSQL_TYPE_GEOMETRY => ("geometry", Kind::Binary),
        T::MYSQL_TYPE_NULL => ("null", Kind::Other),
        T::MYSQL_TYPE_ENUM => ("enum", Kind::Text),
        T::MYSQL_TYPE_SET => ("set", Kind::Text),
        // A computed value without a character set is usually text all the
        // same, so only a stored column counts as binary.
        T::MYSQL_TYPE_STRING if binary && stored(column) => ("binary", Kind::Binary),
        T::MYSQL_TYPE_VAR_STRING | T::MYSQL_TYPE_VARCHAR if binary && stored(column) => {
            ("varbinary", Kind::Binary)
        }
        T::MYSQL_TYPE_STRING if column.flags().contains(ColumnFlags::ENUM_FLAG) => {
            ("enum", Kind::Text)
        }
        T::MYSQL_TYPE_STRING if column.flags().contains(ColumnFlags::SET_FLAG) => {
            ("set", Kind::Text)
        }
        T::MYSQL_TYPE_STRING => ("char", Kind::Text),
        T::MYSQL_TYPE_VAR_STRING | T::MYSQL_TYPE_VARCHAR => ("varchar", Kind::Text),
        _ if binary && stored(column) => ("blob", Kind::Binary),
        _ => ("text", Kind::Text),
    };
    let type_name = if unsigned && kind.is_numeric() && name != "year" {
        format!("{name} unsigned")
    } else {
        name.to_owned()
    };
    Column::new(column.name_str(), type_name, kind)
}

fn stored(column: &MysqlColumn) -> bool {
    !column.org_table_ref().is_empty()
}

/// A row, as text. Without parameters the server already sends text; with them
/// it sends numbers and dates in binary, written here as the server would.
pub(super) fn from_row(row: MysqlRow, columns: &[MysqlColumn]) -> Row {
    row.unwrap_raw()
        .into_iter()
        .zip(columns)
        .map(|(value, column)| from_value(value.unwrap_or(MysqlValue::NULL), column))
        .collect()
}

fn from_value(value: MysqlValue, column: &MysqlColumn) -> Value {
    match value {
        MysqlValue::NULL => Value::Null,
        MysqlValue::Bytes(bytes) if describe(column).kind == Kind::Binary => Value::Bytes(bytes),
        MysqlValue::Bytes(bytes) => Value::from_utf8_or_bytes(bytes),
        MysqlValue::Int(n) => Value::Text(zero_filled(n.to_string(), column)),
        MysqlValue::UInt(n) => Value::Text(zero_filled(n.to_string(), column)),
        MysqlValue::Float(n) => Value::Text(float(f64::from(n), n.to_string())),
        MysqlValue::Double(n) => Value::Text(float(n, n.to_string())),
        MysqlValue::Date(y, mo, d, h, mi, s, us) => {
            let mut text = format!("{y:04}-{mo:02}-{d:02}");
            if column.column_type() != ColumnType::MYSQL_TYPE_DATE {
                let _ = write!(text, " {h:02}:{mi:02}:{s:02}");
                text.push_str(&fraction(us, column.decimals()));
            }
            Value::Text(text)
        }
        MysqlValue::Time(negative, days, h, mi, s, us) => {
            let sign = if negative { "-" } else { "" };
            let hours = days * 24 + u32::from(h);
            let fraction = fraction(us, column.decimals());
            Value::Text(format!("{sign}{hours:02}:{mi:02}:{s:02}{fraction}"))
        }
    }
}

fn zero_filled(digits: String, column: &MysqlColumn) -> String {
    if column.flags().contains(ColumnFlags::ZEROFILL_FLAG) {
        let width = column.column_length() as usize;
        format!("{digits:0>width$}")
    } else {
        digits
    }
}

/// The shortest text that reads back as the same number.
fn float(n: f64, shortest: String) -> String {
    let size = n.abs();
    if size != 0.0 && !(1e-15..1e15).contains(&size) {
        format!("{n:e}")
    } else {
        shortest
    }
}

/// `.5` as the column's own number of digits.
fn fraction(micros: u32, digits: u8) -> String {
    let digits = usize::from(digits);
    if (1..=6).contains(&digits) {
        let all = format!("{micros:06}");
        format!(".{}", all.get(..digits).unwrap_or(&all))
    } else {
        String::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn column(kind: ColumnType, decimals: u8) -> MysqlColumn {
        MysqlColumn::new(kind).with_decimals(decimals)
    }

    #[test]
    fn dates_and_times_read_as_the_server_writes_them() {
        use ColumnType as T;
        for (value, kind, decimals, text) in [
            (
                MysqlValue::Date(2026, 2, 3, 0, 0, 0, 0),
                T::MYSQL_TYPE_DATE,
                0,
                "2026-02-03",
            ),
            (
                MysqlValue::Date(2026, 2, 3, 4, 5, 6, 0),
                T::MYSQL_TYPE_DATETIME,
                0,
                "2026-02-03 04:05:06",
            ),
            (
                MysqlValue::Date(2026, 2, 3, 4, 5, 6, 120_000),
                T::MYSQL_TYPE_DATETIME,
                3,
                "2026-02-03 04:05:06.120",
            ),
            (
                MysqlValue::Date(0, 0, 0, 0, 0, 0, 0),
                T::MYSQL_TYPE_TIMESTAMP,
                0,
                "0000-00-00 00:00:00",
            ),
            (
                MysqlValue::Time(true, 34, 22, 59, 59, 0),
                T::MYSQL_TYPE_TIME,
                0,
                "-838:59:59",
            ),
        ] {
            assert_eq!(
                from_value(value, &column(kind, decimals)),
                Value::from(text)
            );
        }
    }

    #[test]
    fn numbers_keep_every_digit() {
        use ColumnType as T;
        for (value, kind, text) in [
            (
                MysqlValue::UInt(u64::MAX),
                T::MYSQL_TYPE_LONGLONG,
                "18446744073709551615",
            ),
            (
                MysqlValue::Int(i64::MIN),
                T::MYSQL_TYPE_LONGLONG,
                "-9223372036854775808",
            ),
            (MysqlValue::Float(1.1), T::MYSQL_TYPE_FLOAT, "1.1"),
            (MysqlValue::Double(0.1), T::MYSQL_TYPE_DOUBLE, "0.1"),
            (MysqlValue::Double(1e300), T::MYSQL_TYPE_DOUBLE, "1e300"),
        ] {
            assert_eq!(from_value(value, &column(kind, 0)), Value::from(text));
        }
        let filled = column(T::MYSQL_TYPE_LONG, 0)
            .with_flags(ColumnFlags::ZEROFILL_FLAG)
            .with_column_length(5);
        assert_eq!(
            from_value(MysqlValue::Int(42), &filled),
            Value::from("00042")
        );
    }
}
