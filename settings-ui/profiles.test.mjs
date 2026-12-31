// Run: node settings-ui/profiles.test.mjs
import { createRequire } from "node:module";
import assert from "node:assert/strict";

const P = createRequire(import.meta.url)("./profiles.js");
let failures = 0;
function check(name, fn) {
  try { fn(); console.log("  ok  " + name); }
  catch (e) { failures++; console.log("  FAIL " + name + "\n       " + e.message); }
}

check("initial is the upper-cased first letter", () => {
  assert.equal(P.initial("brian"), "B");
  assert.equal(P.initial("  work"), "W");
  assert.equal(P.initial("éva"), "É");
});
check("initial keeps a whole emoji and survives empty names", () => {
  assert.equal(P.initial("😀 fun"), "😀");
  assert.equal(P.initial(""), "?");
  assert.equal(P.initial(null), "?");
});
check("badge text hides zero and caps at 99+", () => {
  assert.equal(P.badgeText(0), "");
  assert.equal(P.badgeText(undefined), "");
  assert.equal(P.badgeText(7), "7");
  assert.equal(P.badgeText(99), "99");
  assert.equal(P.badgeText(100), "99+");
});
check("sorted follows order, then name, without mutating the input", () => {
  const input = [{ name: "b", order: 2 }, { name: "z", order: 1 }, { name: "a", order: 1 }];
  assert.deepEqual(P.sorted(input).map((a) => a.name), ["a", "z", "b"]);
  assert.equal(input[0].name, "b");
});
check("color keeps only #rrggbb", () => {
  assert.equal(P.color("#1daa61"), "#1daa61");
  for (const bad of ["1daa61", "#12", "red", "#1daa61;x", "#1DAA61", null, undefined]) assert.equal(P.color(bad), "", String(bad));
});
check("tabs carry what a tab shows, in order", () => {
  const list = [
    { id: "b", name: "Work", unread: 120, color: "#d9731a", order: 2, detached: true, photo: "data:x" },
    { id: "a", name: " home", unread: 0, color: "red", order: 1 },
  ];
  assert.deepEqual(P.tabs(list, "a"), [
    { id: "a", name: " home", initial: "H", photo: "", color: "", count: "", unread: 0, selected: true, detached: false, asleep: false },
    { id: "b", name: "Work", initial: "W", photo: "data:x", color: "#d9731a", count: "99+", unread: 120, selected: false, detached: true, asleep: false },
  ]);
  assert.deepEqual(P.tabs(null, null), []);
});
if (failures) process.exit(1);
