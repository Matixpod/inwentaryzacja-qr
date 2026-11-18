-- CreateEnum
CREATE TYPE "Role" AS ENUM ('ADMIN', 'TECHNICIAN', 'AUDITOR', 'USER');

-- CreateEnum
CREATE TYPE "EquipmentStatus" AS ENUM ('IN_STOCK', 'IN_USE', 'ASSIGNED', 'IN_REPAIR', 'LOST', 'TO_DISPOSE', 'DISPOSED');

-- CreateEnum
CREATE TYPE "Mobility" AS ENUM ('MOBILE', 'STATIONARY');

-- CreateEnum
CREATE TYPE "RoomKind" AS ENUM ('STANDARD', 'WAREHOUSE', 'SERVICE', 'OFFSITE');

-- CreateEnum
CREATE TYPE "ConfirmationState" AS ENUM ('PENDING', 'CONFIRMED', 'DISCREPANCY');

-- CreateEnum
CREATE TYPE "TicketType" AS ENUM ('FAILURE', 'LOSS');

-- CreateEnum
CREATE TYPE "TicketStage" AS ENUM ('NEW', 'ACCEPTED', 'IN_PROGRESS', 'CLOSED');

-- CreateEnum
CREATE TYPE "TicketResult" AS ENUM ('RESOLVED_ON_SITE', 'REPAIRED', 'UNREPAIRABLE', 'FOUND', 'LOSS_CONFIRMED', 'UNFOUNDED');

-- CreateEnum
CREATE TYPE "SessionScope" AS ENUM ('ROOMS', 'DEPARTMENT');

-- CreateEnum
CREATE TYPE "SessionStatus" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "ScanResult" AS ENUM ('MATCH', 'MATCH_REMOTE', 'OTHER_ROOM', 'SURPLUS', 'UNKNOWN_CODE', 'ALREADY_SCANNED', 'SUSPICIOUS', 'NOT_ALLOWED');

-- CreateEnum
CREATE TYPE "ExpectedOutcome" AS ENUM ('MATCH', 'MATCH_REMOTE', 'OTHER_ROOM', 'MISSING', 'OPTIONAL_NOT_SCANNED');

-- CreateEnum
CREATE TYPE "ResolutionAction" AS ENUM ('UPDATE_LOCATION', 'MARK_LOST', 'MARK_FOUND', 'TO_CLARIFY', 'NOTE');

-- CreateEnum
CREATE TYPE "AuditEntity" AS ENUM ('EQUIPMENT', 'ASSIGNMENT', 'TICKET', 'SESSION', 'USER', 'BUILDING', 'ROOM', 'DEPARTMENT', 'CATEGORY', 'IMPORT');

-- CreateEnum
CREATE TYPE "AuditEventType" AS ENUM ('CREATE', 'IMPORT', 'EDIT', 'STATUS_CHANGE', 'MOVE', 'INSTALL', 'UNINSTALL', 'ASSIGN', 'TRANSFER', 'RETURN', 'RECEIPT_CONFIRMED', 'RECEIPT_DISCREPANCY', 'TICKET_CREATED', 'TICKET_ACCEPTED', 'TICKET_IN_PROGRESS', 'TICKET_CLOSED', 'SESSION_OPENED', 'SESSION_CLOSED', 'SESSION_MEMBER_ADDED', 'SESSION_SCAN', 'SCAN_UNDONE', 'REMOTE_EXCEPTION_GRANTED', 'REMOTE_CONFIRMED', 'REMOTE_CONFIRM_FAILED', 'CORRECTIVE_ACTION', 'RETIRE', 'UNRETIRE', 'DISPOSE', 'ADMIN_CHANGE', 'USER_INVITED', 'ROLE_CHANGED', 'USER_DEACTIVATED', 'USER_REACTIVATED');

-- CreateTable
CREATE TABLE "Building" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Building_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Room" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "buildingId" TEXT,
    "kind" "RoomKind" NOT NULL DEFAULT 'STANDARD',
    "qrCode" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Room_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Department" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Department_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Category" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mobility" "Mobility" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Category_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "auth0Id" TEXT,
    "email" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "company" TEXT,
    "departmentId" TEXT,
    "role" "Role" NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Equipment" (
    "id" TEXT NOT NULL,
    "inventoryNumber" TEXT NOT NULL,
    "serialNumber" TEXT,
    "name" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "purchaseDate" DATE,
    "value" DECIMAL(12,2),
    "status" "EquipmentStatus" NOT NULL DEFAULT 'IN_STOCK',
    "roomId" TEXT NOT NULL,
    "holderId" TEXT,
    "qrCode" TEXT NOT NULL,
    "importId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Equipment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Assignment" (
    "id" TEXT NOT NULL,
    "equipmentId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),
    "conditionOut" TEXT NOT NULL,
    "conditionIn" TEXT,
    "offsite" BOOLEAN NOT NULL,
    "protocolNumber" TEXT NOT NULL,
    "returnProtocolNumber" TEXT,
    "confirmation" "ConfirmationState" NOT NULL DEFAULT 'PENDING',
    "confirmationNote" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "issuedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Assignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Ticket" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "equipmentId" TEXT NOT NULL,
    "type" "TicketType" NOT NULL,
    "stage" "TicketStage" NOT NULL DEFAULT 'NEW',
    "result" "TicketResult",
    "description" TEXT NOT NULL,
    "reporterId" TEXT NOT NULL,
    "assigneeId" TEXT,
    "prevStatus" "EquipmentStatus",
    "prevHolderId" TEXT,
    "prevRoomId" TEXT,
    "sessionId" TEXT,
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Ticket_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventorySession" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "scope" "SessionScope" NOT NULL,
    "departmentId" TEXT,
    "status" "SessionStatus" NOT NULL DEFAULT 'OPEN',
    "createdById" TEXT NOT NULL,
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InventorySession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SessionRoom" (
    "sessionId" TEXT NOT NULL,
    "roomId" TEXT NOT NULL,

    CONSTRAINT "SessionRoom_pkey" PRIMARY KEY ("sessionId","roomId")
);

-- CreateTable
CREATE TABLE "SessionMember" (
    "sessionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SessionMember_pkey" PRIMARY KEY ("sessionId","userId")
);

-- CreateTable
CREATE TABLE "ExpectedItem" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "equipmentId" TEXT NOT NULL,
    "expectedRoomId" TEXT NOT NULL,
    "holderId" TEXT,
    "optional" BOOLEAN NOT NULL,
    "outcome" "ExpectedOutcome",
    "changedByTicketId" TEXT,
    "remoteGrantedById" TEXT,
    "remoteReason" TEXT,
    "remoteFailedAttempts" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExpectedItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Scan" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "equipmentId" TEXT,
    "rawCode" TEXT NOT NULL,
    "roomId" TEXT,
    "scannedById" TEXT NOT NULL,
    "result" "ScanResult" NOT NULL,
    "manual" BOOLEAN NOT NULL,
    "undone" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Scan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Resolution" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "equipmentId" TEXT,
    "scanId" TEXT,
    "action" "ResolutionAction" NOT NULL,
    "note" TEXT,
    "byId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Resolution_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Import" (
    "id" TEXT NOT NULL,
    "number" SERIAL NOT NULL,
    "createdById" TEXT NOT NULL,
    "rowCount" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Import_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Counter" (
    "series" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "value" INTEGER NOT NULL,

    CONSTRAINT "Counter_pkey" PRIMARY KEY ("series","year")
);

-- CreateTable
CREATE TABLE "AuditEvent" (
    "id" BIGSERIAL NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorId" TEXT,
    "type" "AuditEventType" NOT NULL,
    "entityType" "AuditEntity" NOT NULL,
    "entityId" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "context" JSONB,

    CONSTRAINT "AuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Building_name_key" ON "Building"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Room_qrCode_key" ON "Room"("qrCode");

-- CreateIndex
CREATE UNIQUE INDEX "Room_buildingId_name_key" ON "Room"("buildingId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "Department_name_key" ON "Department"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Category_name_key" ON "Category"("name");

-- CreateIndex
CREATE UNIQUE INDEX "User_auth0Id_key" ON "User"("auth0Id");

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Equipment_inventoryNumber_key" ON "Equipment"("inventoryNumber");

-- CreateIndex
CREATE UNIQUE INDEX "Equipment_serialNumber_key" ON "Equipment"("serialNumber");

-- CreateIndex
CREATE UNIQUE INDEX "Equipment_qrCode_key" ON "Equipment"("qrCode");

-- CreateIndex
CREATE INDEX "Equipment_roomId_idx" ON "Equipment"("roomId");

-- CreateIndex
CREATE INDEX "Equipment_holderId_idx" ON "Equipment"("holderId");

-- CreateIndex
CREATE INDEX "Equipment_status_idx" ON "Equipment"("status");

-- CreateIndex
CREATE INDEX "Equipment_categoryId_idx" ON "Equipment"("categoryId");

-- CreateIndex
CREATE UNIQUE INDEX "Assignment_protocolNumber_key" ON "Assignment"("protocolNumber");

-- CreateIndex
CREATE UNIQUE INDEX "Assignment_returnProtocolNumber_key" ON "Assignment"("returnProtocolNumber");

-- CreateIndex
CREATE INDEX "Assignment_equipmentId_idx" ON "Assignment"("equipmentId");

-- CreateIndex
CREATE INDEX "Assignment_userId_idx" ON "Assignment"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Ticket_number_key" ON "Ticket"("number");

-- CreateIndex
CREATE INDEX "Ticket_equipmentId_idx" ON "Ticket"("equipmentId");

-- CreateIndex
CREATE INDEX "Ticket_stage_idx" ON "Ticket"("stage");

-- CreateIndex
CREATE INDEX "InventorySession_status_idx" ON "InventorySession"("status");

-- CreateIndex
CREATE INDEX "SessionMember_userId_idx" ON "SessionMember"("userId");

-- CreateIndex
CREATE INDEX "ExpectedItem_equipmentId_idx" ON "ExpectedItem"("equipmentId");

-- CreateIndex
CREATE UNIQUE INDEX "ExpectedItem_sessionId_equipmentId_key" ON "ExpectedItem"("sessionId", "equipmentId");

-- CreateIndex
CREATE INDEX "Scan_sessionId_equipmentId_idx" ON "Scan"("sessionId", "equipmentId");

-- CreateIndex
CREATE INDEX "Scan_sessionId_createdAt_idx" ON "Scan"("sessionId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Resolution_scanId_key" ON "Resolution"("scanId");

-- CreateIndex
CREATE UNIQUE INDEX "Resolution_sessionId_equipmentId_key" ON "Resolution"("sessionId", "equipmentId");

-- CreateIndex
CREATE UNIQUE INDEX "Import_number_key" ON "Import"("number");

-- CreateIndex
CREATE INDEX "AuditEvent_entityType_entityId_idx" ON "AuditEvent"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "AuditEvent_actorId_idx" ON "AuditEvent"("actorId");

-- CreateIndex
CREATE INDEX "AuditEvent_at_idx" ON "AuditEvent"("at");

-- AddForeignKey
ALTER TABLE "Room" ADD CONSTRAINT "Room_buildingId_fkey" FOREIGN KEY ("buildingId") REFERENCES "Building"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Equipment" ADD CONSTRAINT "Equipment_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Equipment" ADD CONSTRAINT "Equipment_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Equipment" ADD CONSTRAINT "Equipment_holderId_fkey" FOREIGN KEY ("holderId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Equipment" ADD CONSTRAINT "Equipment_importId_fkey" FOREIGN KEY ("importId") REFERENCES "Import"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assignment" ADD CONSTRAINT "Assignment_equipmentId_fkey" FOREIGN KEY ("equipmentId") REFERENCES "Equipment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assignment" ADD CONSTRAINT "Assignment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Assignment" ADD CONSTRAINT "Assignment_issuedById_fkey" FOREIGN KEY ("issuedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_equipmentId_fkey" FOREIGN KEY ("equipmentId") REFERENCES "Equipment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_reporterId_fkey" FOREIGN KEY ("reporterId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_assigneeId_fkey" FOREIGN KEY ("assigneeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_prevHolderId_fkey" FOREIGN KEY ("prevHolderId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_prevRoomId_fkey" FOREIGN KEY ("prevRoomId") REFERENCES "Room"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "InventorySession"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventorySession" ADD CONSTRAINT "InventorySession_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InventorySession" ADD CONSTRAINT "InventorySession_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionRoom" ADD CONSTRAINT "SessionRoom_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "InventorySession"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionRoom" ADD CONSTRAINT "SessionRoom_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionMember" ADD CONSTRAINT "SessionMember_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "InventorySession"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SessionMember" ADD CONSTRAINT "SessionMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpectedItem" ADD CONSTRAINT "ExpectedItem_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "InventorySession"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpectedItem" ADD CONSTRAINT "ExpectedItem_equipmentId_fkey" FOREIGN KEY ("equipmentId") REFERENCES "Equipment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpectedItem" ADD CONSTRAINT "ExpectedItem_expectedRoomId_fkey" FOREIGN KEY ("expectedRoomId") REFERENCES "Room"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpectedItem" ADD CONSTRAINT "ExpectedItem_holderId_fkey" FOREIGN KEY ("holderId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpectedItem" ADD CONSTRAINT "ExpectedItem_changedByTicketId_fkey" FOREIGN KEY ("changedByTicketId") REFERENCES "Ticket"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExpectedItem" ADD CONSTRAINT "ExpectedItem_remoteGrantedById_fkey" FOREIGN KEY ("remoteGrantedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Scan" ADD CONSTRAINT "Scan_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "InventorySession"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Scan" ADD CONSTRAINT "Scan_equipmentId_fkey" FOREIGN KEY ("equipmentId") REFERENCES "Equipment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Scan" ADD CONSTRAINT "Scan_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Scan" ADD CONSTRAINT "Scan_scannedById_fkey" FOREIGN KEY ("scannedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Resolution" ADD CONSTRAINT "Resolution_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "InventorySession"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Resolution" ADD CONSTRAINT "Resolution_equipmentId_fkey" FOREIGN KEY ("equipmentId") REFERENCES "Equipment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Resolution" ADD CONSTRAINT "Resolution_scanId_fkey" FOREIGN KEY ("scanId") REFERENCES "Scan"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Resolution" ADD CONSTRAINT "Resolution_byId_fkey" FOREIGN KEY ("byId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Import" ADD CONSTRAINT "Import_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditEvent" ADD CONSTRAINT "AuditEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- =====================================================================
-- Ręczny SQL (poza możliwościami schematu Prisma)
-- =====================================================================

-- 1. Niezmienialny rejestr zdarzeń: dozwolony wyłącznie INSERT.
CREATE FUNCTION audit_event_block_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'AuditEvent jest tylko do odczytu (operacja %)', TG_OP;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_event_immutable
  BEFORE UPDATE OR DELETE ON "AuditEvent"
  FOR EACH ROW EXECUTE FUNCTION audit_event_block_change();

CREATE TRIGGER audit_event_no_truncate
  BEFORE TRUNCATE ON "AuditEvent"
  FOR EACH STATEMENT EXECUTE FUNCTION audit_event_block_change();

-- 2. Jedno otwarte zgłoszenie na sprzęt.
CREATE UNIQUE INDEX ticket_one_open
  ON "Ticket" ("equipmentId") WHERE stage <> 'CLOSED';

-- 3. Jedno trwające przypisanie na sprzęt.
CREATE UNIQUE INDEX assignment_one_active
  ON "Assignment" ("equipmentId") WHERE "endedAt" IS NULL;

-- 4. Wyszukiwanie odporne na fragmenty i literówki.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX equipment_name_trgm ON "Equipment" USING GIN (name gin_trgm_ops);
CREATE INDEX equipment_inventory_number_trgm ON "Equipment" USING GIN ("inventoryNumber" gin_trgm_ops);
CREATE INDEX equipment_serial_number_trgm ON "Equipment" USING GIN ("serialNumber" gin_trgm_ops);
CREATE INDEX user_last_name_trgm ON "User" USING GIN ("lastName" gin_trgm_ops);
CREATE INDEX room_name_trgm ON "Room" USING GIN (name gin_trgm_ops);

-- 5. Pomieszczenia systemowe (bez budynku). Te same wartości: server/system-rooms.ts.
INSERT INTO "Room" (id, name, "buildingId", kind, "qrCode") VALUES
  ('room_warehouse', 'Magazyn',       NULL, 'WAREHOUSE', 'MAGAZYN'),
  ('room_service',   'Serwis IT',     NULL, 'SERVICE',   'SERW2CE'),
  ('room_offsite',   'Poza siedzibą', NULL, 'OFFSITE',   'PZASEDZ');
