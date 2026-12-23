//! What people may write into the contract.

use soroban_sdk::String;

/// The longest text [`plain`] can check.
const ROOM: usize = 40;

pub fn fits(text: &String, max: u32) -> bool {
    (1..=max).contains(&text.len())
}

/// Letters, digits, spaces and the marks in `also`, with at least one letter or
/// digit. `max` is at most [`ROOM`].
pub fn plain(text: &String, max: u32, also: &[u8]) -> bool {
    if !fits(text, max) {
        return false;
    }
    let mut buf = [0u8; ROOM];
    let bytes = &mut buf[..text.len() as usize];
    text.copy_into_slice(bytes);
    bytes
        .iter()
        .all(|b| b.is_ascii_alphanumeric() || *b == b' ' || also.contains(b))
        && bytes.iter().any(|b| b.is_ascii_alphanumeric())
}
