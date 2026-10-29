-- Mode icons become Bootstrap Icons names instead of emojis. Only the values the
-- seed data (and the Flask app before it) wrote are converted; anything an admin
-- entered by hand is left as is and still shown as text. Idempotent.

UPDATE modes SET icon = 'person-walking' WHERE icon = '🚶';
UPDATE modes SET icon = 'bicycle' WHERE icon = '🚲';
UPDATE modes SET icon = 'bus-front' WHERE icon = '🚌';
UPDATE modes SET icon = 'bus-front train-front' WHERE icon = '🚌🚆';
UPDATE modes SET icon = 'car-front' WHERE icon = '🚗';
UPDATE modes SET icon = 'ev-front' WHERE icon = '🔌';
UPDATE modes SET icon = 'car-front people' WHERE icon = '🚗👥';
UPDATE modes SET icon = 'ev-front people' WHERE icon = '🔌👥';
UPDATE modes SET icon = 'scooter' WHERE icon IN ('🏍️', '🏍');
