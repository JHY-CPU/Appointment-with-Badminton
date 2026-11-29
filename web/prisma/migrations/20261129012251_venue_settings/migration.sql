-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Venue" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "location" TEXT NOT NULL DEFAULT '',
    "courtCount" INTEGER NOT NULL,
    "openHour" INTEGER NOT NULL DEFAULT 7,
    "closeHour" INTEGER NOT NULL DEFAULT 22,
    "maxHoursPerBooking" INTEGER NOT NULL DEFAULT 3,
    "maxHoursPerUserPerDay" INTEGER NOT NULL DEFAULT 4,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "new_Venue" ("courtCount", "createdAt", "id", "location", "name") SELECT "courtCount", "createdAt", "id", "location", "name" FROM "Venue";
DROP TABLE "Venue";
ALTER TABLE "new_Venue" RENAME TO "Venue";
CREATE UNIQUE INDEX "Venue_name_key" ON "Venue"("name");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
