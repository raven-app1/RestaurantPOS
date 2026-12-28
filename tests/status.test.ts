import assert from "node:assert/strict";
import { test } from "node:test";
import {
  STATUS_STYLE,
  canTransitionKitchenStatus,
  deriveTableStatus,
} from "../src/lib/status.ts";

test("KDS transitions enforce legal workflow and block illegal backwards jumps", () => {
  assert.equal(canTransitionKitchenStatus("held", "new"), true);
  assert.equal(canTransitionKitchenStatus("new", "preparing"), true);
  assert.equal(canTransitionKitchenStatus("preparing", "ready"), true);
  assert.equal(canTransitionKitchenStatus("ready", "served"), true);
  assert.equal(canTransitionKitchenStatus("new", "cancelled"), true);

  assert.equal(canTransitionKitchenStatus("served", "preparing"), false);
  assert.equal(canTransitionKitchenStatus("served", "cancelled"), false);
  assert.equal(canTransitionKitchenStatus("cancelled", "new"), false);
  assert.equal(canTransitionKitchenStatus("held", "ready"), false);
  assert.equal(canTransitionKitchenStatus("new", "ready"), false);
});

test("deriveTableStatus enforces precedence ready > preparing > occupied > available", () => {
  assert.equal(deriveTableStatus([]), "available");
  assert.equal(
    deriveTableStatus([
      { type: "dine_in", kitchenStatus: "cancelled", paymentStatus: "voided" },
      { type: "dine_in", kitchenStatus: "served", paymentStatus: "paid" },
    ]),
    "available"
  );
  // Dine-in held marks table occupied.
  assert.equal(
    deriveTableStatus([
      { type: "dine_in", kitchenStatus: "held", paymentStatus: "unpaid" },
    ]),
    "occupied"
  );
  // Unpaid served order stays occupied until paid.
  assert.equal(
    deriveTableStatus([
      { type: "dine_in", kitchenStatus: "served", paymentStatus: "partially_paid" },
    ]),
    "occupied"
  );
  // Preparing beats occupied.
  assert.equal(
    deriveTableStatus([
      { type: "dine_in", kitchenStatus: "new", paymentStatus: "unpaid" },
      { type: "dine_in", kitchenStatus: "preparing", paymentStatus: "unpaid" },
    ]),
    "preparing"
  );
  // Ready beats preparing and occupied even when already paid.
  assert.equal(
    deriveTableStatus([
      { type: "dine_in", kitchenStatus: "preparing", paymentStatus: "unpaid" },
      { type: "dine_in", kitchenStatus: "ready", paymentStatus: "paid" },
    ]),
    "ready"
  );
});

test("canonical STATUS_STYLE matches approved hex tokens", () => {
  assert.equal(STATUS_STYLE.new.accentHex, "#3B82F6");
  assert.equal(STATUS_STYLE.preparing.accentHex, "#F59E0B");
  assert.equal(STATUS_STYLE.ready.accentHex, "#22C55E");
  assert.equal(STATUS_STYLE.ready.bgHex, "#DCFCE7");
  assert.equal(STATUS_STYLE.ready.textHex, "#166534");
  assert.equal(STATUS_STYLE.served.accentHex, "#64748B");
  assert.equal(STATUS_STYLE.held.accentHex, "#F97316");
  assert.equal(STATUS_STYLE.overdue.accentHex, "#EF4444");
});
