-- 多时段预约区间重叠的数据库级兜底（唯一键 @@unique([venueId, courtNo, date, startHour])
-- 只能锁住 startHour，无法覆盖 [startHour, endHour) 区间重叠，例如 9-11 点与 10-12 点）。
-- 触发器在数据库层拒绝任何与既有预约区间相交的写入，作为事务内重叠校验之外的第二层防线。
CREATE TRIGGER "Booking_no_overlap_insert"
BEFORE INSERT ON "Booking"
WHEN EXISTS (
  SELECT 1 FROM "Booking" b
  WHERE b."venueId" = NEW."venueId"
    AND b."courtNo" = NEW."courtNo"
    AND b."date" = NEW."date"
    AND b."startHour" < NEW."endHour"
    AND b."endHour" > NEW."startHour"
)
BEGIN
  SELECT RAISE(ABORT, 'booking_overlap');
END;

CREATE TRIGGER "Booking_no_overlap_update"
BEFORE UPDATE OF "venueId", "courtNo", "date", "startHour", "endHour" ON "Booking"
WHEN EXISTS (
  SELECT 1 FROM "Booking" b
  WHERE b."id" <> OLD."id"
    AND b."venueId" = NEW."venueId"
    AND b."courtNo" = NEW."courtNo"
    AND b."date" = NEW."date"
    AND b."startHour" < NEW."endHour"
    AND b."endHour" > NEW."startHour"
)
BEGIN
  SELECT RAISE(ABORT, 'booking_overlap');
END;
