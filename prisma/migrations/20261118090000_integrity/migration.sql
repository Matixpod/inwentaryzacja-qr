-- Dodatkowe ograniczenia integralności (ręczny SQL).

-- 1. Wpis historii nie może stracić autora: użytkowników się dezaktywuje, nie usuwa.
ALTER TABLE "AuditEvent" DROP CONSTRAINT "AuditEvent_actorId_fkey";
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_actorId_fkey"
  FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 2. Pomieszczenia: co najwyżej jedno systemowe każdego rodzaju,
--    a zwykłe pomieszczenie zawsze należy do budynku.
CREATE UNIQUE INDEX room_one_per_system_kind
  ON "Room" (kind) WHERE kind <> 'STANDARD';

ALTER TABLE "Room" ADD CONSTRAINT room_standard_has_building
  CHECK (kind <> 'STANDARD' OR "buildingId" IS NOT NULL);

-- 3. Jedna przestrzeń kodów QR dla sprzętu i pomieszczeń: adres /s/<kod>
--    musi wskazywać dokładnie jeden obiekt.
CREATE FUNCTION qr_code_unique_across() RETURNS trigger AS $$
DECLARE
  taken boolean;
BEGIN
  IF TG_TABLE_NAME = 'Room' THEN
    SELECT EXISTS (SELECT 1 FROM "Equipment" WHERE "qrCode" = NEW."qrCode") INTO taken;
  ELSE
    SELECT EXISTS (SELECT 1 FROM "Room" WHERE "qrCode" = NEW."qrCode") INTO taken;
  END IF;
  IF taken THEN
    RAISE EXCEPTION 'Kod QR % jest już używany', NEW."qrCode"
      USING ERRCODE = 'unique_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER room_qr_code_unique_across
  BEFORE INSERT OR UPDATE OF "qrCode" ON "Room"
  FOR EACH ROW EXECUTE FUNCTION qr_code_unique_across();

CREATE TRIGGER equipment_qr_code_unique_across
  BEFORE INSERT OR UPDATE OF "qrCode" ON "Equipment"
  FOR EACH ROW EXECUTE FUNCTION qr_code_unique_across();
