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
      items: { tasks: true },
      tasks: true,
      repositories: true,
    },
    {
      legacy: false,
      items: { retired: false, gitActions: false },
      tasks: false,
      repositories: false,
    },
  ])("resolves items from overrides: %o", (row) => {
    const visibility = resolveThreadDetailsVisibility({
      threadDetailsItems: row.items,
      threadDetailsUsageEnabled: row.legacy,
    });
    expect(visibility.tasks).toBe(row.tasks);
    expect(visibility.servers).toBe(true);
    expect(visibility.gitActions).toBe(false);
    expect(visibility.branch).toBe(true);
    expect(visibility.changes).toBe(true);
    expect(visibility.repositories).toBe(row.repositories);
  });
  // #endregion kw:thread-details-layout

  it.each([{}, { gitActions: false }, { gitActions: true, repositories: false }])(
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
      // #region kw:thread-details-layout
      "threadGoal",
      "projectPin",
      // #endregion kw:thread-details-layout
      "relationships",
      "tasks",
      // #region kw:branch-actions
      "branchSync",
      // #endregion kw:branch-actions
      // #region kw:run-app
      "runApp",
      // #endregion kw:run-app
      "machineLoad",
      "environment",
      "workspace",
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
    const moved = moveThreadDetailsBlock(order, "machineLoad", "threadGoal");
    expect(moved[0]).toBe("machineLoad");
    expect(
      moveThreadDetailsBlock(
        resolveThreadDetailsOrder({ threadDetailsOrder: moved }),
        "machineLoad",
        // #region kw:run-app
        "runApp",
        // #endregion kw:run-app
      ),
    ).toEqual([]);
    expect(moveThreadDetailsBlock(order, "threadGoal", "projectPin").slice(0, 2)).toEqual([
      "projectPin",
      "threadGoal",
    ]);
    // #endregion kw:thread-details-layout
  });
});
