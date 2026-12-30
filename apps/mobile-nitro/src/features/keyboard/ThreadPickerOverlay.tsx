// #region kw:ctrl-thread-picker
import { useAtomValue } from "@effect/atom-react";
import { threadPickerAtom } from "@t3tools/client-runtime/state/thread-list";
import { useLayoutEffect, useRef } from "react";
import { AnimationCurve, Text, View, type ViewRef } from "nitro-ui-renderer";
import { useIsSplitExpanded } from "../../navigation/splitView.ts";
import { useSafeArea } from "../../ui/safeArea.ts";
import { colorWithAlpha, useTheme } from "../../ui/theme.ts";

export function ThreadPickerOverlay() {
  const selected = useAtomValue(threadPickerAtom);
  const split = useIsSplitExpanded();
  const theme = useTheme();
  const { top } = useSafeArea("top");
  const backdrop = useRef<ViewRef>(null);
  const active = selected !== null;
  useLayoutEffect(() => {
    const view = backdrop.current;
    if (!view) return;
    view.animate(active ? 0.15 : 0.12, AnimationCurve.EaseOut, () => {
      view.opacity = active ? 1 : 0;
    });
  }, [active]);
  return (
    <View
      ref={backdrop}
      isUserInteractionEnabled={false}
      layout={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
      style={{ opacity: 0, background: colorWithAlpha(theme.screen, 0.38) }}
    >
      {selected && !split && (
        <View
          isUserInteractionEnabled={false}
          layout={{ position: "absolute", top, left: 0, right: 0, padding: 12 }}
          style={{ background: theme.cardAlt }}
        >
          <Text fontSize={15} fontWeight="medium" color={theme.foreground} numberOfLines={1}>
            {selected.thread.title}
          </Text>
        </View>
      )}
    </View>
  );
}
// #endregion kw:ctrl-thread-picker
