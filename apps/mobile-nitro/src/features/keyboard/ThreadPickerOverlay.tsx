// #region kw:ctrl-thread-picker
import { useAtomValue } from "@effect/atom-react";
import { threadPickerAtom } from "@t3tools/client-runtime/state/thread-list";
import { Text, View } from "nitro-ui-renderer";
import { useIsSplitExpanded } from "../../navigation/splitView.ts";
import { useSafeArea } from "../../ui/safeArea.ts";
import { colorWithAlpha, useTheme } from "../../ui/theme.ts";

export function ThreadPickerOverlay() {
  const selected = useAtomValue(threadPickerAtom);
  const split = useIsSplitExpanded();
  const theme = useTheme();
  const { top } = useSafeArea("top");
  if (!selected) return null;
  return (
    <View
      isUserInteractionEnabled={false}
      layout={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
      style={{ background: colorWithAlpha(theme.screen, 0.38) }}
    >
      {!split && (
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
