-- Desktop/mobile login nonce'larini initiator, owner, chat va device proof'lar bilan bog'lash.
-- Eski D1 bazasida bir marta bajaring; schema.sql yangi o'rnatmalar uchun ham yangilandi.
ALTER TABLE logins ADD COLUMN binding TEXT;
