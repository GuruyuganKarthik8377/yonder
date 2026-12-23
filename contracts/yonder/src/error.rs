use soroban_sdk::contracterror;

/// Everything the contract refuses, for the website to put in plain words.
#[contracterror]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Error {
    /// There is no star at those coordinates.
    NoStar = 1,
    /// Someone claimed this star first.
    AlreadyClaimed = 2,
    /// There is no hunt with that id.
    NoHunt = 3,
    /// The prize is negative or too large, or there are 0 or too many places.
    BadPrize = 4,
    /// A text is empty or too long, or a title, a nickname or a dedication has
    /// unusual characters.
    BadText = 5,
    /// A hunt must end in the future, and within 30 days.
    BadEnd = 6,
    /// The hunt has ended.
    HuntOver = 7,
    /// The hunt has not ended yet.
    HuntStillOpen = 8,
    /// This player is already in the hunt.
    AlreadyJoined = 9,
    /// Join the hunt before solving it.
    NotJoined = 10,
    /// This player has already won a prize in this hunt.
    AlreadySolved = 11,
    /// Every prize has been won.
    NoPlacesLeft = 12,
    /// The leftover prizes have already been sent back.
    AlreadyRefunded = 13,
    /// There is no certificate with that id.
    NoCertificate = 14,
    /// A discovery belongs to whoever made it: certificates cannot be moved.
    NotTransferable = 15,
    /// This hunt is for players who hold more certificates.
    NotEnoughStars = 16,
    /// A hunt has room for 10 hints.
    TooManyHints = 17,
    /// A hunt has room for 1000 players.
    HuntFull = 18,
    /// Only its discoverer can dedicate a star.
    NotYours = 19,
    /// A star is dedicated once.
    AlreadyDedicated = 20,
    /// This player already has a home star in this hunt.
    AlreadySettled = 21,
    /// These two have already joined their stars.
    AlreadyMet = 22,
    /// Both people need a home star before they can meet.
    NoHomeStar = 23,
    /// Nobody can meet themselves.
    OnlyYou = 24,
}
