import { describe, expect, it } from "vite-plus/test";

import {
  moveThreadDetailsBlock,
  resolveThreadDetailsOrder,
  resolveThreadDetailsVisibility,
  setThreadDetailsItem,
  THREAD_DETAILS_ITEMS,
} from "./threadDetailsItems";

describe("thread details items", () => {
  // #region kw:thread-details-layout
  it.each([
    {
      legacy: true,
      items: { tasks: true, repositories: false },
      tasks: true,
      gitActions: true,
    },
    {
      legacy: false,
      items: { retired: false, gitActions: false },
      tasks: false,
      gitActions: false,
    },
  ])("resolves items from overrides: %o", (row) => {
    const visibility = resolveThreadDetailsVisibility({
      threadDetailsItems: row.items,
      threadDetailsUsageEnabled: row.legacy,
    });
    expect(visibility.tasks).toBe(row.tasks);
    expect(visibility.servers).toBe(true);
    expect(visibility.gitActions).toBe(row.gitActions);
    expect(visibility.repositories).toBe(false);
  });
  // #endregion kw:thread-details-layout

  it.each([{}, { gitActions: false }])(
    "keeps Repositories where it was when Git actions changes: %o",
    (items) => {
      const settings = { threadDetailsItems: items, threadDetailsUsageEnabled: false };
      const before = resolveThreadDetailsVisibility(settings);
      const gitActions = THREAD_DETAILS_ITEMS.find((item) => item.id === "gitActions")!;
      const after = resolveThreadDetailsVisibility({
        ...settings,
        threadDetailsItems: setThreadDetailsItem(settings, gitActions, !before.gitActions),
      });
      expect(after.gitActions).toBe(!before.gitActions);
      expect(after.repositories).toBe(before.repositories);
    },
  );

  it("orders blocks from the saved list, keeping unknown ids out and missing ones near their default neighbor", () => {
    expect(
      resolveThreadDetailsOrder({
        threadDetailsOrder: ["relationships", "retired", "environment", "branch", "relationships"],
      }),
    ).toEqual([
      "relationships",
      "tasks",
      // #region kw:branch-actions
      "branchSync",
      // #endregion kw:branch-actions
      "machineLoad",
      "environment",
      "openIn",
      "scripts",
      "branch",
      "git",
      "repositories",
      "servers",
      "automations",
    ]);
  });

  it("saves an order equal to the default as empty", () => {
    const order = resolveThreadDetailsOrder({ threadDetailsOrder: [] });
    // #region kw:thread-details-layout
    const moved = moveThreadDetailsBlock(order, "machineLoad", "environment");
    expect(moved[0]).toBe("machineLoad");
    expect(
      moveThreadDetailsBlock(
        resolveThreadDetailsOrder({ threadDetailsOrder: moved }),
        "machineLoad",
        "branchSync",
      ),
    ).toEqual([]);
    // #endregion kw:thread-details-layout
    expect(moveThreadDetailsBlock(order, "environment", "openIn").slice(0, 2)).toEqual([
      "openIn",
      "environment",
    ]);
  });
});
