import {
  ComponentProps,
  ComponentRef,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";
import { StatusBar } from "expo-status-bar";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import Svg, { Path } from "react-native-svg";
import type { ApiUser } from "../../services/apiClient";
import { getStoredCaptures, type StoredCapture } from "../captures/captureStorage";
import CivicPulseLogo from "./CivicPulseLogo";
import HighlightScene, { SceneKind } from "./HighlightScenes";

type IconName = ComponentProps<typeof Ionicons>["name"];

export type Highlight = {
  kind?: SceneKind;
  label: string;
  place: string;
  ago: string;
  photoUri?: string;
  captureId?: string;
};

type HomeScreenProps = {
  onCapture: () => void;
  pendingCount: number;
  notice: string;
  onDismissNotice: () => void;
  onLearnMore?: () => void;
  authStatus: "restoring" | "signed-out" | "signed-in";
  authUser: ApiUser | null;
  authMessage: string;
  signingOut: boolean;
  unboundCaptureCount: number;
  syncPendingCount: number;
  syncUploadingCount: number;
  syncUploadedCount: number;
  syncFailedCount: number;
  syncError: string | null;
  syncing: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
  onRetryAuth: () => void;
  onClaimOfflineCaptures: () => void;
  onRetrySync: () => void;
  capturesCount?: number;
  draftsCount?: number | null;
  reportsCount?: number | null;
  onOpenCaptures: () => void;
  onOpenDrafts: () => void;
  onOpenReports: () => void;
  highlights?: Highlight[];
};

const NAVY = "#06214A";
const BLUE = "#0859A8";
const CYAN = "#0CB8E0";

const BADGE_ICONS: Record<SceneKind, IconName> = {
  garbage: "trash",
  pothole: "warning",
  streetlight: "bulb",
};

function formatAge(capturedAt: string): string {
  const timestamp = Date.parse(capturedAt);
  if (!Number.isFinite(timestamp)) return "Date unavailable";
  const elapsedMinutes = Math.max(0, Math.floor((Date.now() - timestamp) / 60_000));
  if (elapsedMinutes < 60) return `${elapsedMinutes}m ago`;
  const elapsedHours = Math.floor(elapsedMinutes / 60);
  if (elapsedHours < 24) return `${elapsedHours}h ago`;
  return `${Math.floor(elapsedHours / 24)}d ago`;
}

function toHighlight(capture: StoredCapture): Highlight {
  const place = capture.latitude !== null && capture.longitude !== null
    ? `${capture.latitude.toFixed(4)}, ${capture.longitude.toFixed(4)}`
    : "Location unavailable";
  return {
    captureId: capture.captureId,
    photoUri: capture.photoUri,
    label: capture.reportId !== null
      ? "Report submitted"
      : capture.draftId !== null
        ? "Uploaded capture"
        : "Captured photo",
    place,
    ago: formatAge(capture.capturedAt),
  };
}

export default function HomeScreen(props: HomeScreenProps) {
  const {
    authStatus,
    authUser,
    authMessage,
    syncPendingCount,
    syncFailedCount,
    syncUploadingCount,
    syncUploadedCount,
  } = props;
  const window = useWindowDimensions();
  const width = Math.min(window.width, 480);
  // Converts a measurement on the 446px-wide design to this screen
  const s = (n: number) => (n * width) / 446;
  const t = (
    size: number,
    color = NAVY,
    weight: "400" | "600" | "700" = "400",
  ) => ({ fontSize: s(size), color, fontWeight: weight });
  const press = ({ pressed }: { pressed: boolean }) => ({
    opacity: pressed ? 0.85 : 1,
  });

  const [page, setPage] = useState(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [captureLoadRetry, setCaptureLoadRetry] = useState(0);
  const [captureLoad, setCaptureLoad] = useState<{
    accountUserId: number;
    captures: StoredCapture[];
    loading: boolean;
    error: string;
  } | null>(null);
  const [unavailablePhotoIds, setUnavailablePhotoIds] = useState<Set<string>>(
    () => new Set(),
  );
  const carouselRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const currentPageRef = useRef(0);
  const accountUserId = authStatus === "signed-in" ? authUser?.id ?? null : null;
  const accountCaptureLoad = captureLoad?.accountUserId === accountUserId
    ? captureLoad
    : null;
  const userCaptures = accountCaptureLoad?.captures ?? [];
  const slides = props.highlights?.length
    ? props.highlights
    : userCaptures.map(toHighlight);
  const slideWidth = s(402);

  useEffect(() => {
    let active = true;
    if (accountUserId === null) {
      setCaptureLoad(null);
      setUnavailablePhotoIds(new Set());
      return () => {
        active = false;
      };
    }

    setCaptureLoad({
      accountUserId,
      captures: [],
      loading: true,
      error: "",
    });
    setUnavailablePhotoIds(new Set());
    void getStoredCaptures(accountUserId)
      .then((captures) => {
        if (active) {
          setCaptureLoad({
            accountUserId,
            captures,
            loading: false,
            error: "",
          });
        }
      })
      .catch(() => {
        if (active) {
          setCaptureLoad({
            accountUserId,
            captures: [],
            loading: false,
            error: "Saved photos could not be loaded from this device.",
          });
        }
      });

    return () => {
      active = false;
    };
  }, [accountUserId, captureLoadRetry]);

  useEffect(() => {
    currentPageRef.current = 0;
    setPage(0);
    carouselRef.current?.scrollTo({ x: 0, animated: false });
  }, [accountUserId, slides.length, slideWidth]);

  useEffect(() => {
    if (slides.length < 2) return undefined;
    const timer = setInterval(() => {
      const nextPage = (currentPageRef.current + 1) % slides.length;
      currentPageRef.current = nextPage;
      setPage(nextPage);
      carouselRef.current?.scrollTo({
        x: nextPage * slideWidth,
        animated: true,
      });
    }, 5000);
    return () => clearInterval(timer);
  }, [slides.length, slideWidth]);

  const hour = new Date().getHours();
  const greeting =
    hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const firstName =
    authStatus === "signed-in" ? authUser?.name?.split(" ")[0] : undefined;

  const waiting = Math.max(
    syncPendingCount + syncUploadingCount + syncFailedCount,
    props.pendingCount,
  );
  const stats: {
    icon: IconName;
    value: number | string;
    label: string;
    color: string;
    onPress: () => void;
  }[] = [
    {
      icon: "camera",
      value:
        props.capturesCount ??
        (accountUserId === null
          ? Math.max(props.pendingCount, syncUploadedCount + waiting)
          : userCaptures.length),
      label: "My Captures",
      color: "#0872C4",
      onPress: props.onOpenCaptures,
    },
    {
      icon: "document-text",
      value: props.draftsCount ?? (authStatus === "signed-in" ? "…" : 0),
      label: "My Drafts",
      color: CYAN,
      onPress: props.onOpenDrafts,
    },
    {
      icon: "checkmark-circle",
      value: props.reportsCount ?? (authStatus === "signed-in" ? "…" : 0),
      label: "My Reports",
      color: CYAN,
      onPress: props.onOpenReports,
    },
    {
      icon: "sync",
      value: waiting,
      label: syncFailedCount
        ? `${syncFailedCount} failed sync`
        : props.syncing
          ? "Syncing…"
          : "Pending Sync",
      color: syncFailedCount ? "#B3261E" : "#0872C4",
      onPress:
        authStatus === "signed-in"
          ? props.onRetrySync
          : () => setSettingsOpen(true),
    },
  ];

  const action = (
    label: string,
    onPress: () => void,
    primary = true,
    disabled = false,
  ) => (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.sheetButton,
        {
          backgroundColor: primary ? BLUE : "#E8F3FA",
          opacity: disabled ? 0.6 : 1,
        },
      ]}
    >
      <Text style={{ color: primary ? "#FFFFFF" : NAVY, fontWeight: "700" }}>
        {label}
      </Text>
    </Pressable>
  );
  const capturePhotosLoading = authStatus === "restoring"
    || (accountUserId !== null && (accountCaptureLoad?.loading ?? true));
  const capturePhotosError = accountCaptureLoad?.error ?? "";

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="dark" />
      <ScrollView
        contentContainerStyle={{
          flexGrow: 1,
          width,
          alignSelf: "center",
          paddingBottom: s(28),
        }}
        bounces={false}
      >
        <Svg
          pointerEvents="none"
          style={{ position: "absolute", bottom: 0 }}
          width={width}
          height={s(120)}
          viewBox="0 0 446 120"
        >
          <Path
            d="M0 45C90 0 170 95 270 70S400 30 446 55V120H0Z"
            fill="#BDEAF8"
          />
          <Path
            d="M0 90C100 55 200 125 300 100S400 75 446 92V120H0Z"
            fill="#94DCF3"
          />
        </Svg>

        <View
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
            paddingHorizontal: s(24),
            paddingTop: s(40),
          }}
        >
          <View>
            <CivicPulseLogo width={s(230)} />
            <Text
              style={[
                t(23, CYAN, "700"),
                { marginLeft: s(65), marginTop: -s(8) },
              ]}
            >
              Camera
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Profile and settings"
            hitSlop={12}
            onPress={() => setSettingsOpen(true)}
            style={styles.profileButton}
          >
            <Ionicons name="person-circle" size={s(38)} color="#1488C8" />
            {authMessage || props.unboundCaptureCount > 0 ? (
              <View style={styles.dot} />
            ) : null}
          </Pressable>
        </View>

        <View style={{ paddingHorizontal: s(27), marginTop: s(30) }}>
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            style={t(29, NAVY, "700")}
          >
            {greeting}
            {firstName ? `, ${firstName}` : ""}!
          </Text>
          <Text style={[t(21), { marginTop: s(2) }]}>
            Make your community better.
          </Text>
        </View>

        <View
          style={{
            marginHorizontal: s(22),
            marginTop: s(28),
            height: s(262),
            borderRadius: s(18),
            overflow: "hidden",
            backgroundColor: "rgba(255,255,255,0.82)",
          }}
        >
          {slides.length > 0 ? (
            <ScrollView
              ref={carouselRef}
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              onMomentumScrollEnd={(e) => {
                const nextPage = Math.max(
                  0,
                  Math.min(
                    slides.length - 1,
                    Math.round(e.nativeEvent.contentOffset.x / slideWidth),
                  ),
                );
                currentPageRef.current = nextPage;
                setPage(nextPage);
              }}
            >
              {slides.map((h, i) => {
                const photoKey = h.captureId ?? h.photoUri ?? `highlight-${i}`;
                const photoUri = h.photoUri && !unavailablePhotoIds.has(photoKey)
                  ? h.photoUri
                  : null;
                return (
                  <View
                    key={photoKey}
                    style={{ width: slideWidth, height: s(262) }}
                  >
                    {photoUri ? (
                      <Image
                        source={{ uri: photoUri }}
                        accessibilityLabel={h.label}
                        resizeMode="cover"
                        onError={() => {
                          setUnavailablePhotoIds((current) => {
                            const next = new Set(current);
                            next.add(photoKey);
                            return next;
                          });
                        }}
                        style={StyleSheet.absoluteFill}
                      />
                    ) : h.kind ? (
                      <HighlightScene
                        kind={h.kind}
                        width={slideWidth}
                        height={s(262)}
                      />
                    ) : (
                      <View style={[StyleSheet.absoluteFill, styles.photoUnavailable]}>
                        <Ionicons name="image-outline" size={s(44)} color="#5B7891" />
                        <Text style={[t(14, "#52697C", "600"), { marginTop: s(8) }]}>
                          Photo unavailable
                        </Text>
                      </View>
                    )}
                    <View
                      style={[
                        styles.chip,
                        {
                          left: s(14),
                          top: s(14),
                          height: s(49),
                          borderRadius: s(25),
                          paddingHorizontal: s(17),
                          gap: s(12),
                        },
                      ]}
                    >
                      <Ionicons
                        name={h.kind ? BADGE_ICONS[h.kind] : "camera"}
                        size={s(26)}
                        color="#0872C4"
                      />
                      <Text style={t(16, NAVY, "700")}>{h.label}</Text>
                    </View>
                    <View
                      style={[
                        styles.chip,
                        {
                          right: s(9),
                          top: s(15),
                          height: s(36),
                          borderRadius: s(14),
                          paddingHorizontal: s(11),
                          backgroundColor: "rgba(6,33,74,0.85)",
                        },
                      ]}
                    >
                      <Text style={t(17, "#FFFFFF", "600")}>
                        {i + 1} / {slides.length}
                      </Text>
                    </View>
                    <View
                      style={[
                        styles.chip,
                        {
                          left: s(8),
                          right: s(9),
                          bottom: s(6),
                          height: s(44),
                          borderRadius: s(20),
                          paddingHorizontal: s(16),
                          gap: s(8),
                        },
                      ]}
                    >
                      <Ionicons name="location" size={s(20)} color={NAVY} />
                      <Text numberOfLines={1} style={[t(14), { flex: 1 }]}>
                        {h.place}
                      </Text>
                      <Ionicons name="time-outline" size={s(20)} color={NAVY} />
                      <Text style={t(14)}>{h.ago}</Text>
                    </View>
                  </View>
                );
              })}
            </ScrollView>
          ) : (
            <View style={styles.photoEmpty}>
              {capturePhotosLoading ? (
                <>
                  <ActivityIndicator color={BLUE} />
                  <Text style={[t(14, "#52697C", "600"), { marginTop: s(10) }]}>
                    Loading your saved photos…
                  </Text>
                </>
              ) : capturePhotosError ? (
                <>
                  <Text style={[t(14, "#8C202A", "600"), { textAlign: "center" }]}>
                    {capturePhotosError}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setCaptureLoadRetry((current) => current + 1)}
                    style={styles.photoRetry}
                  >
                    <Text style={t(13, BLUE, "700")}>Retry</Text>
                  </Pressable>
                </>
              ) : (
                <>
                  <Ionicons name="images-outline" size={s(42)} color="#5B7891" />
                  <Text style={[t(14, "#52697C", "600"), { marginTop: s(10), textAlign: "center" }]}>
                    {accountUserId === null
                      ? "Sign in to see photos saved to your account."
                      : "Your captured photos will appear here."}
                  </Text>
                </>
              )}
            </View>
          )}
        </View>

        {slides.length > 1 && (
          <View
            style={{
              flexDirection: "row",
              justifyContent: "center",
              gap: s(15),
              marginTop: s(12),
            }}
          >
            {slides.map((_, i) => (
              <View
                key={i}
                style={{
                  width: s(11),
                  height: s(11),
                  borderRadius: s(6),
                  backgroundColor: i === page ? CYAN : "#A9DCF0",
                }}
              />
            ))}
          </View>
        )}

        <Pressable
          accessibilityRole="button"
          onPress={props.onCapture}
          style={(state) => [
            { marginHorizontal: s(20), marginTop: s(13) },
            press(state),
          ]}
        >
          <LinearGradient
            colors={["#0968B5", "#064A92"]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={[
              styles.row,
              {
                height: s(75),
                borderRadius: s(32),
                justifyContent: "center",
                gap: s(20),
              },
            ]}
          >
            <Ionicons name="camera" size={s(40)} color="#FFFFFF" />
            <Text style={t(23, "#FFFFFF", "700")}>Start Capturing</Text>
            <Ionicons
              name="chevron-forward"
              size={s(26)}
              color="#FFFFFF"
              style={{ position: "absolute", right: s(24) }}
            />
          </LinearGradient>
        </Pressable>

        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            paddingHorizontal: s(20),
            marginTop: s(19),
            columnGap: s(12),
            rowGap: s(11),
          }}
        >
          {stats.map((item, i) => (
            <Pressable
              key={item.label}
              accessibilityRole="button"
              onPress={item.onPress}
              style={(state) => [
                styles.stat,
                styles.row,
                {
                  width: s(197),
                  height: s(83),
                  borderRadius: s(16),
                  paddingLeft: s(19),
                  paddingRight: s(12),
                },
                press(state),
              ]}
            >
              <Ionicons name={item.icon} size={s(34)} color={item.color} />
              <View style={{ flex: 1, marginLeft: s(19) }}>
                <Text style={t(23, NAVY, "700")}>{item.value}</Text>
                <Text numberOfLines={1} style={t(14)}>
                  {item.label}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={s(18)} color={NAVY} />
            </Pressable>
          ))}
        </View>
      </ScrollView>

      {/* Account, sync and offline claims live behind the gear */}
      <Modal
        visible={settingsOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setSettingsOpen(false)}
      >
        <Pressable
          style={styles.backdrop}
          onPress={() => setSettingsOpen(false)}
          accessibilityLabel="Close settings"
        />
        <View style={styles.sheet}>
          <Text style={styles.sheetTitle}>
            {authStatus === "signed-in" ? authUser?.name : "Resident account"}
          </Text>
          <Text style={styles.sheetText}>
            {authStatus === "restoring"
              ? "Checking saved session…"
              : authStatus === "signed-in"
                ? authUser?.email
                : "Sign in to bind new captures to your account"}
          </Text>
          {authStatus === "restoring" && <ActivityIndicator color={BLUE} />}
          {authMessage ? <Text style={styles.error}>{authMessage}</Text> : null}
          {authMessage
            ? action("Check session", props.onRetryAuth, false)
            : null}
          {authStatus === "signed-in" && (
            <>
              <Text style={styles.sheetText}>
                {syncUploadedCount} uploaded · {syncPendingCount} waiting
                {syncUploadingCount ? ` · ${syncUploadingCount} uploading` : ""}
              </Text>
              {syncFailedCount > 0 && (
                <Text style={styles.error}>
                  {syncFailedCount} need attention. Retry here or from the
                  gallery.
                </Text>
              )}
              {props.syncError ? (
                <Text style={styles.error}>{props.syncError}</Text>
              ) : null}
              {syncPendingCount + syncFailedCount > 0 &&
                action(
                  props.syncing ? "Syncing…" : "Retry synchronization",
                  props.onRetrySync,
                  false,
                  props.syncing,
                )}
              {props.unboundCaptureCount > 0 &&
                action(
                  `Review offline captures (${props.unboundCaptureCount})`,
                  () => {
                    setSettingsOpen(false);
                    props.onClaimOfflineCaptures();
                  },
                )}
              {action(
                props.signingOut ? "Signing out…" : "Sign out",
                props.onSignOut,
                true,
                props.signingOut,
              )}
            </>
          )}
          {authStatus === "signed-out" &&
            action("Sign in", () => {
              setSettingsOpen(false);
              props.onSignIn();
            })}
          {action(
            "Learn more",
            props.onLearnMore ??
              (() =>
                Alert.alert(
                  "CivicPulse Camera",
                  "Take photos of community issues with accurate location details.",
                )),
            false,
          )}
        </View>
      </Modal>

      {props.notice ? (
        <Pressable
          onPress={props.onDismissNotice}
          accessibilityRole="button"
          accessibilityLabel="Dismiss message"
          style={styles.toast}
        >
          <Text accessibilityLiveRegion="polite" style={styles.toastText}>
            {props.notice}
          </Text>
        </Pressable>
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: "#E6F6FD" },
  row: { flexDirection: "row", alignItems: "center" },
  chip: {
    position: "absolute",
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "rgba(245,248,252,0.93)",
  },
  photoEmpty: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
  },
  profileButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
  },
  photoRetry: {
    marginTop: 12,
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: 18,
    backgroundColor: "#E8F3FA",
  },
  photoUnavailable: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#DCECF5",
  },
  stat: {
    backgroundColor: "rgba(255,255,255,0.82)",
    borderWidth: 1,
    borderColor: "#FFFFFF",
    shadowColor: "#0D86C9",
    shadowOpacity: 0.12,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 3 },
  },
  dot: {
    position: "absolute",
    right: -1,
    top: -1,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: "#E5484D",
  },
  backdrop: { flex: 1, backgroundColor: "rgba(6,33,74,0.4)" },
  sheet: {
    backgroundColor: "#FFFFFF",
    padding: 20,
    paddingBottom: 36,
    gap: 10,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
  },
  sheetTitle: { color: NAVY, fontSize: 18, fontWeight: "700" },
  sheetText: { color: "#52697C", fontSize: 14 },
  error: { color: "#8C202A", fontSize: 14 },
  sheetButton: {
    minHeight: 46,
    borderRadius: 23,
    alignItems: "center",
    justifyContent: "center",
  },
  toast: {
    position: "absolute",
    left: 16,
    right: 16,
    bottom: 24,
    padding: 14,
    borderRadius: 14,
    backgroundColor: NAVY,
  },
  toastText: { color: "#FFFFFF", fontSize: 13, textAlign: "center" },
});
