CREATE TABLE skid_current_prices (
    offer_id text PRIMARY KEY,
    title text NOT NULL,
    store text NOT NULL,
    price bigint NOT NULL CHECK (price > 0 AND price < 10000000000),
    observed_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL,
    available boolean NOT NULL DEFAULT true
);
CREATE TABLE skid_price_history (
    offer_id text NOT NULL,
    observed_at timestamptz NOT NULL,
    price bigint NOT NULL CHECK (price > 0 AND price < 10000000000),
    PRIMARY KEY (offer_id, observed_at)
);
CREATE TABLE skid_price_watches (
    user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    offer_id text NOT NULL REFERENCES skid_current_prices(offer_id),
    target_price bigint NOT NULL CHECK (target_price > 0 AND target_price < 10000000000),
    triggered boolean NOT NULL DEFAULT false,
    version bigint NOT NULL DEFAULT 1,
    alert_count bigint NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, offer_id)
);
