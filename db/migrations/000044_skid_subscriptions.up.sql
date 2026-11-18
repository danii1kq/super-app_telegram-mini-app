CREATE TABLE skid_subscriptions (
    user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    section text NOT NULL CHECK (section IN ('sweets','drinks','dairy','grocery','meat','ready','produce','home','care','kids','pets','other')),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, section)
);

CREATE TABLE skid_seen_offers (
    event_key text PRIMARY KEY,
    first_seen_at timestamptz NOT NULL DEFAULT now()
);
