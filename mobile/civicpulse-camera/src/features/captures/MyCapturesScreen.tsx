import {
  ComponentProps,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  Image,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { getStoredCaptures, type StoredCapture } from "./captureStorage";
import { isCaptureVisibleToAccount } from "./captureOwnership";

type MyCapturesScreenProps = {
  onBack: () => void;
  accountUserId: number | null;
  syncRevision: number;
  onRetryCapture: (captureId: string) => Promise<void>;
};

type IconName = ComponentProps<typeof Ionicons>["name"];

const NAVY = "#06214A";
const BLUE = "#0859A8";
const MUTED = "#5B7189";
const RED = "#A52B36";

const SYNC_STYLES: Record<
  StoredCapture["syncStatus"],
  { icon: IconName; color: string }
> = {
  pending: { icon: "time", color: "#B86E00" },
  uploading: { icon: "cloud-upload", color: BLUE },
  uploaded: { icon: "cloud-done", color: "#146C2E" },
  failed: { icon: "alert", color: RED },
};

export default function MyCapturesScreen({
  onBack,
  accountUserId,
  syncRevision,
  onRetryCapture,
}: MyCapturesScreenProps) {
  const [captures, setCaptures] = useState<StoredCapture[]>([]);
  const [selectedCapture, setSelectedCapture] = useState<StoredCapture | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [retryError, setRetryError] = useState("");
  const [retryingCaptureId, setRetryingCaptureId] = useState<string | null>(
    null,
  );
  const [unavailableImages, setUnavailableImages] = useState<Set<string>>(
    () => new Set(),
  );
  const lastAccountUserId = useRef(accountUserId);
  const accountGeneration = useRef(0);
  const captureLoadSequence = useRef(0);
  const retrySequence = useRef(0);
  const mounted = useRef(true);
  const screenContext = useRef({
    accountUserId,
    captureId: null as string | null,
    generation: 0,
  });
  const { width } = useWindowDimensions();
  const contentWidth = Math.min(width, 600);
  const columns = contentWidth >= 500 ? 3 : 2;
  const gap = 12;
  const tileSize = (contentWidth - 40 - gap * (columns - 1)) / columns;
  const visibleCaptures = captures.filter((capture) =>
    isCaptureVisibleToAccount(capture.accountUserId, accountUserId),
  );
  const visibleSelectedCapture =
    selectedCapture &&
    isCaptureVisibleToAccount(selectedCapture.accountUserId, accountUserId)
      ? selectedCapture
      : null;
  const selectedCaptureId = visibleSelectedCapture?.captureId ?? null;

  useLayoutEffect(() => {
    const previousContext = screenContext.current;
    const accountChanged = lastAccountUserId.current !== accountUserId;
    const captureChanged = previousContext.captureId !== selectedCaptureId;
    if (accountChanged || captureChanged) {
      screenContext.current = {
        accountUserId,
        captureId: selectedCaptureId,
        generation: previousContext.generation + 1,
      };
      retrySequence.current += 1;
      setRetryingCaptureId(null);
      setRetryError("");
    }

    if (accountChanged) {
      lastAccountUserId.current = accountUserId;
      accountGeneration.current += 1;
      captureLoadSequence.current += 1;
      setSelectedCapture(null);
      setCaptures([]);
    }
  }, [accountUserId, selectedCaptureId]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      captureLoadSequence.current += 1;
      retrySequence.current += 1;
    };
  }, []);

  function getCurrentCaptureGeneration(captureId: string): number | null {
    const context = screenContext.current;
    return mounted.current &&
      context.accountUserId === accountUserId &&
      context.captureId === captureId
      ? context.generation
      : null;
  }

  function isCurrentUiRequest(
    requestAccountUserId: number | null,
    captureId: string,
    generation: number,
  ): boolean {
    const context = screenContext.current;
    return (
      mounted.current &&
      context.accountUserId === requestAccountUserId &&
      context.captureId === captureId &&
      context.generation === generation
    );
  }

  async function loadCaptures(
    forAccountUserId: number | null,
    isStillRelevant: () => boolean = () => true,
  ) {
    const requestId = ++captureLoadSequence.current;
    const requestAccountGeneration = accountGeneration.current;
    const isCurrentRequest = () =>
      mounted.current &&
      requestId === captureLoadSequence.current &&
      requestAccountGeneration === accountGeneration.current &&
      screenContext.current.accountUserId === forAccountUserId &&
      isStillRelevant();
    if (!isCurrentRequest()) return;

    setLoading(true);
    setLoadError("");
    try {
      const savedCaptures = await getStoredCaptures(forAccountUserId);
      if (isCurrentRequest()) {
        setCaptures(savedCaptures);
        setSelectedCapture((current) =>
          current
            ? (savedCaptures.find(
                (capture) => capture.captureId === current.captureId,
              ) ?? null)
            : null,
        );
        setUnavailableImages(new Set());
      }
    } catch {
      if (isCurrentRequest()) {
        setCaptures([]);
        setLoadError(
          "Your saved captures could not be loaded. Check your device storage and try again.",
        );
      }
    } finally {
      if (isCurrentRequest()) setLoading(false);
    }
  }

  useEffect(() => {
    void loadCaptures(accountUserId);
  }, [accountUserId, syncRevision]);

  async function retryCapture(captureId: string) {
    const generation = getCurrentCaptureGeneration(captureId);
    if (generation === null || accountUserId === null) return;
    const requestId = ++retrySequence.current;
    const isCurrentRequest = () =>
      requestId === retrySequence.current &&
      isCurrentUiRequest(accountUserId, captureId, generation);
    setRetryingCaptureId(captureId);
    setRetryError("");
    try {
      await onRetryCapture(captureId);
    } catch (error) {
      if (isCurrentRequest()) {
        setRetryError(
          error instanceof Error
            ? error.message
            : "This capture could not be retried.",
        );
      }
    } finally {
      if (isCurrentRequest()) setRetryingCaptureId(null);
    }
  }

  function markImageUnavailable(captureId: string) {
    setUnavailableImages((current) => new Set(current).add(captureId));
  }

  function renderPhoto(
    capture: StoredCapture,
    photoWidth: number,
    photoHeight: number,
    detail = false,
  ) {
    const size = { width: photoWidth, height: photoHeight };
    if (unavailableImages.has(capture.captureId)) {
      return (
        <View style={[styles.imageUnavailable, size]}>
          <Ionicons
            name="image-outline"
            size={detail ? 44 : 30}
            color={MUTED}
          />
          <Text style={styles.unavailableText}>Photo unavailable</Text>
        </View>
      );
    }
    return (
      <Image
        source={{ uri: capture.photoUri }}
        style={size}
        resizeMode="cover"
        onError={() => markImageUnavailable(capture.captureId)}
        accessible
        accessibilityLabel={`Capture from ${new Date(capture.capturedAt).toLocaleString()}`}
      />
    );
  }

  const primary = (
    content: React.ReactNode,
    onPress: () => void,
    disabled = false,
  ) => (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={[styles.buttonWrap, disabled && styles.disabled]}
      accessibilityRole="button"
    >
      <LinearGradient colors={["#0968B5", "#064A92"]} style={styles.button}>
        {content}
      </LinearGradient>
    </Pressable>
  );

  function renderDetail(capture: StoredCapture) {
    const sync = SYNC_STYLES[capture.syncStatus];
    const retrying = retryingCaptureId === capture.captureId;
    const rows: [IconName, string, string | null][] = [
      [
        "navigate-outline",
        "Location status",
        capture.locationStatus === "available" ? "Available" : "Unavailable",
      ],
      [
        "location-outline",
        "Coordinates",
        capture.latitude !== null && capture.longitude !== null
          ? `${capture.latitude.toFixed(6)}, ${capture.longitude.toFixed(6)}`
          : null,
      ],
      [
        "locate-outline",
        "Location accuracy",
        capture.accuracy !== null ? `±${Math.round(capture.accuracy)} m` : null,
      ],
      [
        "person-outline",
        "Account",
        capture.accountUserId === null
          ? "Unbound capture saved offline"
          : "Bound to your resident account",
      ],
    ];

    return (
      <ScrollView contentContainerStyle={styles.detailContent}>
        <View style={styles.hero}>
          {renderPhoto(capture, contentWidth - 40, 340, true)}
        </View>
        <View style={styles.card}>
          <View style={[styles.syncPill, { backgroundColor: sync.color }]}>
            <Ionicons name={sync.icon} size={15} color="#FFFFFF" />
            <Text style={styles.syncPillText}>
              {syncStatusLabel(capture.syncStatus)}
            </Text>
          </View>
          <Text style={styles.detailDate}>
            {new Date(capture.capturedAt).toLocaleString()}
          </Text>
          {rows.map(([icon, label, value]) =>
            value ? (
              <View key={label} style={styles.detailRow}>
                <View style={styles.detailIcon}>
                  <Ionicons name={icon} size={18} color={BLUE} />
                </View>
                <View style={styles.flex}>
                  <Text style={styles.detailLabel}>{label}</Text>
                  <Text style={styles.detailValue}>{value}</Text>
                </View>
              </View>
            ) : null,
          )}
          {capture.lastSyncError ? (
            <Text accessibilityLiveRegion="polite" style={styles.syncError}>
              {capture.lastSyncError}
            </Text>
          ) : null}
          {retryError ? (
            <Text accessibilityLiveRegion="polite" style={styles.syncError}>
              {retryError}
            </Text>
          ) : null}
          {capture.syncStatus === "failed" && accountUserId !== null
            ? primary(
                retrying ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.buttonText}>Retry upload</Text>
                ),
                () => void retryCapture(capture.captureId),
                retrying,
              )
            : null}
        </View>
      </ScrollView>
    );
  }

  function renderBody() {
    if (visibleSelectedCapture) return renderDetail(visibleSelectedCapture);
    if (loading) {
      return (
        <View style={styles.state}>
          <ActivityIndicator size="large" color={BLUE} />
          <Text style={styles.stateText}>Loading your captures…</Text>
        </View>
      );
    }
    if (loadError) {
      return (
        <View style={styles.state}>
          <View style={styles.stateIcon}>
            <Ionicons name="alert-circle" size={40} color={RED} />
          </View>
          <Text style={styles.stateText}>{loadError}</Text>
          {primary(
            <Text style={styles.buttonText}>Try again</Text>,
            () => void loadCaptures(accountUserId),
          )}
        </View>
      );
    }
    if (visibleCaptures.length === 0) {
      return (
        <View style={styles.state}>
          <View style={styles.stateIcon}>
            <Ionicons name="images" size={40} color={BLUE} />
          </View>
          <Text style={styles.emptyTitle}>No captures yet</Text>
          <Text style={styles.stateText}>
            Photos you confirm will be saved here on your device.
          </Text>
        </View>
      );
    }
    return (
      <ScrollView contentContainerStyle={styles.grid}>
        {visibleCaptures.map((capture) => {
          const sync = SYNC_STYLES[capture.syncStatus];
          const date = new Date(capture.capturedAt);
          return (
            <Pressable
              key={capture.captureId}
              onPress={() => setSelectedCapture(capture)}
              style={({ pressed }) => [styles.tile, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel={`View ${syncStatusLabel(capture.syncStatus)} capture from ${date.toLocaleString()}`}
            >
              <View style={styles.tileClip}>
                {renderPhoto(capture, tileSize, tileSize * 1.15)}
                <View
                  style={[styles.statusBadge, { backgroundColor: sync.color }]}
                >
                  <Ionicons name={sync.icon} size={14} color="#FFFFFF" />
                  {capture.syncStatus === "failed" ? (
                    <Text style={styles.badgeText}>Retry needed</Text>
                  ) : null}
                </View>
                <View style={styles.dateBar}>
                  <Text numberOfLines={1} style={styles.dateText}>
                    {date.toLocaleDateString(undefined, {
                      day: "numeric",
                      month: "short",
                    })}
                    ,{" "}
                    {date.toLocaleTimeString(undefined, {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </Text>
                </View>
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={[styles.content, { width: contentWidth }]}>
        <View style={styles.header}>
          <Pressable
            onPress={
              visibleSelectedCapture ? () => setSelectedCapture(null) : onBack
            }
            style={styles.backButton}
            accessibilityRole="button"
            accessibilityLabel={
              visibleSelectedCapture ? "Back to captures" : "Back to home"
            }
          >
            <Ionicons name="chevron-back" size={24} color={NAVY} />
          </Pressable>
          <Text style={styles.title}>
            {visibleSelectedCapture ? "Capture details" : "My Captures"}
          </Text>
          {!visibleSelectedCapture && (
            <Text style={styles.subtitle}>
              {visibleCaptures.length}{" "}
              {visibleCaptures.length === 1 ? "capture" : "captures"} saved on
              this device
            </Text>
          )}
        </View>
        {renderBody()}
      </View>
    </SafeAreaView>
  );
}

function syncStatusLabel(status: StoredCapture["syncStatus"]): string {
  switch (status) {
    case "pending":
      return "Waiting to upload";
    case "uploading":
      return "Uploading";
    case "uploaded":
      return "Uploaded to CivicPulse";
    case "failed":
      return "Needs attention";
  }
}

const shadow = {
  elevation: 3,
  shadowColor: "#0D418F",
  shadowOpacity: 0.12,
  shadowRadius: 10,
  shadowOffset: { width: 0, height: 4 },
};

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: "#E6F6FD" },
  content: { flex: 1, alignSelf: "center" },
  flex: { flex: 1 },
  header: { paddingHorizontal: 20, paddingTop: 36, paddingBottom: 8 },
  backButton: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#FFFFFF",
    marginBottom: 16,
    ...shadow,
  },
  title: { color: NAVY, fontSize: 28, fontWeight: "800", letterSpacing: -0.4 },
  subtitle: { color: MUTED, fontSize: 15, marginTop: 4 },
  grid: {
    padding: 20,
    paddingTop: 12,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
  },
  tile: { borderRadius: 20, backgroundColor: "#FFFFFF", ...shadow },
  tileClip: { borderRadius: 20, overflow: "hidden" },
  pressed: { opacity: 0.85 },
  statusBadge: {
    position: "absolute",
    top: 8,
    right: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    padding: 6,
    borderRadius: 14,
  },
  badgeText: { color: "#FFFFFF", fontSize: 10, fontWeight: "700" },
  dateBar: {
    position: "absolute",
    left: 6,
    right: 6,
    bottom: 6,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 13,
    backgroundColor: "rgba(245,248,252,0.93)",
  },
  dateText: { color: NAVY, fontSize: 12, fontWeight: "700" },
  imageUnavailable: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#D8EEF9",
  },
  unavailableText: { color: MUTED, fontSize: 11, marginTop: 4 },
  detailContent: { padding: 20, paddingTop: 12, gap: 14 },
  hero: { borderRadius: 22, overflow: "hidden" },
  card: {
    padding: 16,
    borderRadius: 22,
    backgroundColor: "#FFFFFF",
    ...shadow,
  },
  syncPill: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 14,
  },
  syncPillText: { color: "#FFFFFF", fontSize: 12, fontWeight: "700" },
  detailDate: { color: NAVY, fontSize: 17, fontWeight: "800", marginTop: 12 },
  detailRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginTop: 14,
  },
  detailIcon: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#EAF5FD",
  },
  detailLabel: { color: MUTED, fontSize: 12 },
  detailValue: { color: NAVY, fontSize: 14, fontWeight: "700", marginTop: 2 },
  syncError: { marginTop: 12, color: RED, fontSize: 13, lineHeight: 19 },
  state: {
    flex: 1,
    padding: 32,
    alignItems: "center",
    justifyContent: "center",
    gap: 12,
  },
  stateIcon: {
    width: 88,
    height: 88,
    borderRadius: 30,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#FFFFFF",
    ...shadow,
  },
  emptyTitle: { color: NAVY, fontSize: 19, fontWeight: "800" },
  stateText: {
    color: MUTED,
    fontSize: 14,
    lineHeight: 21,
    textAlign: "center",
  },
  buttonWrap: { alignSelf: "stretch", marginTop: 16 },
  button: {
    minHeight: 50,
    borderRadius: 25,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonText: { color: "#FFFFFF", fontSize: 15, fontWeight: "700" },
  disabled: { opacity: 0.6 },
});
