use serde::Serialize;

use crate::error::DbError;

/// What a console command can do.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Risk {
    /// It only looks.
    Read,
    /// It changes keys. Also anything not known.
    Write,
    /// It empties or reconfigures the server.
    Danger,
    /// It would hold the connection for good.
    Never,
}

const READ: &[&str] = &[
    "GET",
    "MGET",
    "STRLEN",
    "GETRANGE",
    "SUBSTR",
    "EXISTS",
    "TYPE",
    "TTL",
    "PTTL",
    "EXPIRETIME",
    "PEXPIRETIME",
    "SCAN",
    "KEYS",
    "RANDOMKEY",
    "DBSIZE",
    "INFO",
    "PING",
    "ECHO",
    "TIME",
    "HGET",
    "HMGET",
    "HGETALL",
    "HKEYS",
    "HVALS",
    "HLEN",
    "HEXISTS",
    "HSCAN",
    "HSTRLEN",
    "HRANDFIELD",
    "HTTL",
    "HPTTL",
    "LRANGE",
    "LLEN",
    "LINDEX",
    "LPOS",
    "SMEMBERS",
    "SISMEMBER",
    "SMISMEMBER",
    "SCARD",
    "SSCAN",
    "SRANDMEMBER",
    "SINTER",
    "SUNION",
    "SDIFF",
    "SINTERCARD",
    "ZRANGE",
    "ZREVRANGE",
    "ZRANGEBYSCORE",
    "ZREVRANGEBYSCORE",
    "ZRANGEBYLEX",
    "ZREVRANGEBYLEX",
    "ZCARD",
    "ZSCORE",
    "ZMSCORE",
    "ZRANK",
    "ZREVRANK",
    "ZCOUNT",
    "ZLEXCOUNT",
    "ZSCAN",
    "ZRANDMEMBER",
    "ZINTER",
    "ZUNION",
    "ZDIFF",
    "ZINTERCARD",
    "XRANGE",
    "XREVRANGE",
    "XLEN",
    "XINFO",
    "XPENDING",
    "PFCOUNT",
    "GETBIT",
    "BITCOUNT",
    "BITPOS",
    "BITFIELD_RO",
    "GEOPOS",
    "GEODIST",
    "GEOSEARCH",
    "GEOHASH",
    "GEORADIUS_RO",
    "GEORADIUSBYMEMBER_RO",
    "OBJECT",
    "DUMP",
    "LASTSAVE",
    "ROLE",
    "COMMAND",
    "LOLWUT",
    "SORT_RO",
    "EVAL_RO",
    "EVALSHA_RO",
    "FCALL_RO",
    "TOUCH",
    "HELLO",
    "JSON.GET",
    "JSON.TYPE",
    "JSON.MGET",
    "JSON.STRLEN",
    "JSON.ARRLEN",
    "JSON.OBJLEN",
    "JSON.OBJKEYS",
];

/// Subcommands that only look, of commands that otherwise do more.
const READ_PARTS: &[(&str, &[&str])] = &[
    ("CONFIG", &["GET", "HELP"]),
    ("CLIENT", &["LIST", "INFO", "GETNAME", "ID", "HELP"]),
    ("SLOWLOG", &["GET", "LEN", "HELP"]),
    (
        "LATENCY",
        &["LATEST", "HISTORY", "GRAPH", "DOCTOR", "HISTOGRAM", "HELP"],
    ),
    (
        "MEMORY",
        &["USAGE", "STATS", "DOCTOR", "MALLOC-STATS", "HELP"],
    ),
    (
        "ACL",
        &["WHOAMI", "LIST", "USERS", "GETUSER", "CAT", "LOG", "HELP"],
    ),
    (
        "CLUSTER",
        &[
            "INFO", "NODES", "SLOTS", "SHARDS", "KEYSLOT", "MYID", "HELP",
        ],
    ),
    ("SCRIPT", &["EXISTS", "HELP"]),
    ("FUNCTION", &["LIST", "STATS", "DUMP", "HELP"]),
    (
        "PUBSUB",
        &[
            "CHANNELS",
            "NUMSUB",
            "NUMPAT",
            "SHARDCHANNELS",
            "SHARDNUMSUB",
            "HELP",
        ],
    ),
    ("MODULE", &["LIST", "HELP"]),
];

const DANGER: &[&str] = &[
    "FLUSHDB",
    "FLUSHALL",
    "SHUTDOWN",
    "CONFIG",
    "DEBUG",
    "SWAPDB",
    "MIGRATE",
    "REPLICAOF",
    "SLAVEOF",
    "CLUSTER",
    "FAILOVER",
    "SCRIPT",
    "FUNCTION",
    "MODULE",
    "ACL",
    "BGREWRITEAOF",
    "BGSAVE",
    "SAVE",
    "CLIENT",
    "RESTORE",
    "PSUBSCRIBE",
];

const NEVER: &[&str] = &[
    "MONITOR",
    "SUBSCRIBE",
    "PSUBSCRIBE",
    "SSUBSCRIBE",
    "SYNC",
    "PSYNC",
    "SELECT",
    "AUTH",
    "QUIT",
    "RESET",
    "WAIT",
    "WAITAOF",
    "MULTI",
    "EXEC",
    "DISCARD",
    "WATCH",
    "UNWATCH",
    "BLPOP",
    "BRPOP",
    "BLMOVE",
    "BRPOPLPUSH",
    "BLMPOP",
    "BZPOPMIN",
    "BZPOPMAX",
    "BZMPOP",
];

/// Says what a command can do. When in doubt it writes.
#[must_use]
pub fn classify(words: &[String]) -> Risk {
    let word = |i: usize| {
        words
            .get(i)
            .map(|w| w.to_ascii_uppercase())
            .unwrap_or_default()
    };
    let (name, part) = (word(0), word(1));
    let is = |list: &[&str]| list.contains(&name.as_str());
    let blocks = name.starts_with("XREAD") && words.iter().any(|w| w.eq_ignore_ascii_case("BLOCK"));
    if is(NEVER) || blocks {
        return Risk::Never;
    }
    let looks = READ_PARTS
        .iter()
        .any(|(command, parts)| *command == name && parts.contains(&part.as_str()));
    if is(READ) || looks || name == "XREAD" {
        Risk::Read
    } else if is(DANGER) {
        Risk::Danger
    } else {
        Risk::Write
    }
}

/// The commands that start with what was typed.
#[must_use]
pub fn complete(start: &str) -> Vec<&'static str> {
    const WRITE: &[&str] = &[
        "SET", "SETEX", "SETNX", "MSET", "APPEND", "INCR", "INCRBY", "DECR", "DECRBY", "DEL",
        "UNLINK", "EXPIRE", "PEXPIRE", "EXPIREAT", "PERSIST", "RENAME", "RENAMENX", "COPY", "HSET",
        "HDEL", "HINCRBY", "LPUSH", "RPUSH", "LPOP", "RPOP", "LSET", "LREM", "LTRIM", "SADD",
        "SREM", "SPOP", "SMOVE", "ZADD", "ZREM", "ZINCRBY", "ZPOPMIN", "ZPOPMAX", "XADD", "XDEL",
        "XTRIM", "PFADD", "PUBLISH", "EVAL", "JSON.SET", "JSON.DEL",
    ];
    let start = start.to_ascii_uppercase();
    let mut found: Vec<&str> = [READ, WRITE, DANGER]
        .into_iter()
        .flatten()
        .copied()
        .filter(|c| c.starts_with(&start) && !NEVER.contains(c))
        .collect();
    found.sort_unstable();
    found.dedup();
    found
}

/// Cuts a console line into words: quotes keep blanks together, and `\n`,
/// `\"` and the like work inside double quotes as in `redis-cli`.
pub fn split_words(line: &str) -> Result<Vec<String>, DbError> {
    let mut words = Vec::new();
    let mut chars = line.chars().peekable();
    let open = || DbError::invalid("A quote is not closed");
    loop {
        while chars.next_if(|c| c.is_whitespace()).is_some() {}
        if chars.peek().is_none() {
            return Ok(words);
        }
        let mut word = String::new();
        while let Some(c) = chars.next_if(|c| !c.is_whitespace()) {
            match c {
                '"' => loop {
                    match chars.next().ok_or_else(open)? {
                        '"' => break,
                        '\\' => word.push(match chars.next().ok_or_else(open)? {
                            'n' => '\n',
                            'r' => '\r',
                            't' => '\t',
                            other => other,
                        }),
                        other => word.push(other),
                    }
                },
                '\'' => loop {
                    match chars.next().ok_or_else(open)? {
                        '\'' => break,
                        '\\' if chars.peek() == Some(&'\'') => {
                            word.push('\'');
                            chars.next();
                        }
                        other => word.push(other),
                    }
                },
                other => word.push(other),
            }
        }
        words.push(word);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_line_is_cut_like_the_tool_does() {
        for (line, words) in [
            ("  get  a ", vec!["get", "a"]),
            (r#"set a "b \"c\"\n""#, vec!["set", "a", "b \"c\"\n"]),
            (r"set a 'it\'s {}'", vec!["set", "a", "it's {}"]),
            (r#"set a """#, vec!["set", "a", ""]),
            ("", vec![]),
        ] {
            assert_eq!(split_words(line).unwrap(), words, "{line}");
        }
        assert!(split_words("set a \"b").is_err());
    }

    #[test]
    fn commands_are_judged() {
        for (line, risk) in [
            ("get a", Risk::Read),
            ("CONFIG GET maxmemory", Risk::Read),
            ("config set maxmemory 1", Risk::Danger),
            ("FLUSHALL", Risk::Danger),
            ("DEL a", Risk::Write),
            ("WHATEVER", Risk::Write),
            ("MONITOR", Risk::Never),
            ("XREAD COUNT 1 STREAMS a 0", Risk::Read),
            ("XREAD BLOCK 0 STREAMS a $", Risk::Never),
            ("BLPOP a 0", Risk::Never),
        ] {
            assert_eq!(classify(&split_words(line).unwrap()), risk, "{line}");
        }
        assert_eq!(complete("jso").first(), Some(&"JSON.ARRLEN"));
        assert!(!complete("").contains(&"MONITOR"));
    }
}
