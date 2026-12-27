import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import BottomSheet, { BottomSheetScrollView } from '@gorhom/bottom-sheet';
import Animated, { ReduceMotion, interpolate, useAnimatedReaction, useAnimatedStyle, useReducedMotion, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { makeStyles } from './theme';
import { t, useLocale } from '@babana/i18n';

/**
 * Feuille du bas qu'on baisse pour donner la place à la carte (27 décembre : accueil, attente et
 * suivi du Client ; accueil du Chauffeur), sur `@gorhom/bottom-sheet` -- le doigt suivi sur le fil de l'interface, deux positions :
 * le haut seul (`peek`), ou tout le contenu.
 *
 * La carte reste entière sous la feuille, qui la couvre : `onCover` donne la hauteur couverte, que
 * l'écran passe à la carte (`bottomInset`) pour garder le départ, la moto ou le trajet dans la
 * partie visible. Le contenu reste rendu en entier : rien n'apparaît d'un coup en remontant. Feuille
 * baissée, il ne défile pas -- le doigt fait d'abord remonter la feuille.
 *
 * **Jamais bloquante** (règles de `motion.ts`, WHITE-SCREEN) :
 * - pas d'animation d'entrée (`animateOnMount` faux) : la feuille est posée d'emblée, ouverte ;
 * - téléphone sans animations (`useReducedMotion`) : une feuille simple, sans la bibliothèque,
 *   posée au bas de l'écran, qui se baisse et se remonte d'un appui sur la poignée, sans mouvement ;
 * - échéance : si la feuille n'a pas pris sa place `SHEET_BACKSTOP_MS` après l'ouverture, la même
 *   feuille simple la remplace.
 *
 * `coverValue` suit la hauteur couverte image par image, sur le fil de l'interface : ce qui flotte au-dessus
 * du bord de la feuille (boutons de la carte) la suit pendant le geste, sans attendre qu'elle se pose.
 * Les fonctions animées portent leur directive \`'worklet'\` : ce paquet est compilé par \`tsc\`, et
 * c'est le greffon de l'app qui le charge qui les reconnaît.
 *
 * `peekPlacement="bottom"` (accueil du Chauffeur, 27 décembre) : le haut gardé est en bas de la
 * feuille, le reste au-dessus. En baissant la feuille, le reste monte et s'efface sous la poignée --
 * il ne reste que le bas. Le décalage suit la position de la feuille, image par image.
 *
 * Elle se rouvre d'elle-même quand `openKey` change -- une étape de la course, un contrôle de
 * sécurité, un bouton « Réessayer » ne restent jamais sous le bord. Baissée, la partie repliée sort
 * de l'arbre d'accessibilité : le lecteur d'écran ne lit pas ce qui ne se voit pas.
 */

/**
 * La fonction seule, hors de son module : compilé par `tsc` en CommonJS, un appel direct dans une
 * fonction animée capturerait l'objet du module entier (`react_native_worklets_1`), que Worklets ne
 * sait pas copier vers le fil de l'interface (« Cannot copy value of type NativeWorklets », vu sur
 * émulateur le 27 décembre) -- et les animations de l'app s'arrêtaient.
 */
const callOnJS = scheduleOnRN;

/** Délai laissé à la feuille pour prendre sa place avant la feuille simple (même filet qu'`Appear`). */
export const SHEET_BACKSTOP_MS = 1_200;
/** Part de l'écran que la feuille ouverte ne dépasse jamais : la carte en garde le haut. */
const MAX_SHARE = 0.85;
/** Hauteur supposée du haut gardé avant sa mesure. */
const PEEK_ESTIMATE = 120;
const HANDLE_HEIGHT = 24;

interface Props {
  /** Toujours visible : sous la poignée (défaut), ou en bas de la feuille (`peekPlacement`). */
  peek: React.ReactNode;
  /** Où est ce qui reste visible feuille baissée : en haut (défaut) ou en bas de la feuille. */
  peekPlacement?: 'top' | 'bottom';
  /** Ce qui se replie. */
  children?: React.ReactNode;
  /** Le style de la feuille (fond, coins, ombre, marges intérieures) : celui de l'écran. */
  style?: StyleProp<ViewStyle>;
  /** Une nouvelle valeur rouvre la feuille. */
  openKey?: string;
  /** La hauteur de carte couverte, à chaque position prise. */
  onCover?: (height: number) => void;
  /** La hauteur couverte, image par image (fil de l'interface) : pour ce qui flotte au-dessus. */
  coverValue?: SharedValue<number>;
  testID?: string;
}

export function SlidingSheet(props: Props) {
  const reduced = useReducedMotion();
  const [fallback, setFallback] = useState(false);
  if (reduced || fallback) return <StaticSheet {...props} />;
  return <AnimatedSheet {...props} onStuck={() => setFallback(true)} />;
}

/** Ce que la feuille garde de l'écran : fond et coins pour le fond, ombre pour le cadre, le reste
 * (marges intérieures) pour le contenu. La marge négative qui chevauchait la carte n'a plus lieu
 * d'être : la feuille est posée sur la carte. */
function splitStyle(style: StyleProp<ViewStyle>) {
  const {
    backgroundColor,
    borderTopLeftRadius,
    borderTopRightRadius,
    shadowColor,
    shadowOpacity,
    shadowRadius,
    shadowOffset,
    elevation,
    gap,
    ...content
  } = StyleSheet.flatten(style) ?? {};
  delete content.marginTop;
  return {
    background: { backgroundColor, borderTopLeftRadius, borderTopRightRadius },
    shadow: { shadowColor, shadowOpacity, shadowRadius, shadowOffset, elevation },
    content,
    gap: typeof gap === 'number' ? gap : 10,
  };
}

function AnimatedSheet({ peek, peekPlacement = 'top', children, style, openKey, onCover, coverValue, testID, onStuck }: Props & { onStuck: () => void }) {
  const styles = useStyles();
  useLocale();
  const sheetRef = useRef<BottomSheet>(null);
  const [containerHeight, setContainerHeight] = useState(0);
  const [peekHeight, setPeekHeight] = useState(PEEK_ESTIMATE);
  const [collapsed, setCollapsed] = useState(false);
  const animatedIndex = useSharedValue(-1);
  const animatedPosition = useSharedValue(0);
  const frameHeight = useSharedValue(0);
  // Haut gardé en bas : la distance du haut du contenu à ce bloc, que le contenu remonte feuille
  // baissée ; et le reste, effacé à mesure.
  const peekOffset = useSharedValue(0);
  const bottomPeek = peekPlacement === 'bottom';
  const shiftStyle = useAnimatedStyle(() => {
    'worklet';
    const open = Math.min(1, Math.max(0, animatedIndex.value));
    return { transform: [{ translateY: bottomPeek ? -(1 - open) * peekOffset.value : 0 }] };
  });
  const fadeStyle = useAnimatedStyle(() => {
    'worklet';
    const open = Math.min(1, Math.max(0, animatedIndex.value));
    return { opacity: bottomPeek ? interpolate(open, [0, 1], [0, 1]) : 1 };
  });
  const parts = splitStyle(style);
  const cover = useRef(onCover);
  cover.current = onCover;
  const heightNow = useRef(containerHeight);
  heightNow.current = containerHeight;

  // Feuille posée, puis à chaque mouvement : la hauteur couverte suit sa nouvelle place dès le
  // départ du mouvement, pour que la carte glisse avec elle.
  const report = useCallback((position: number) => {
    if (heightNow.current > 0) cover.current?.(Math.max(0, heightNow.current - position));
  }, []);

  // Feuille posée sans animation (`animateOnMount` faux) : la bibliothèque n'appelle alors ni
  // `onChange` ni `onAnimate`. Chaque fois qu'elle se pose sur une de ses positions, elle le dit.
  useAnimatedReaction(
    () => {
      'worklet';
      return Number.isInteger(animatedIndex.value) && animatedIndex.value >= 0 ? Math.round(animatedPosition.value) : -1;
    },
    (position, previous) => {
      'worklet';
      if (position >= 0 && position !== previous) callOnJS(report, position);
    }
  );
  // Image par image : la hauteur couverte, pour ce qui flotte au-dessus du bord.
  useAnimatedReaction(
    () => {
      'worklet';
      return frameHeight.value > 0 && animatedIndex.value >= 0 ? Math.max(0, frameHeight.value - animatedPosition.value) : -1;
    },
    (covered) => {
      'worklet';
      if (coverValue && covered >= 0) coverValue.value = covered;
    }
  );

  // Échéance : une feuille qui n'a jamais pris de place est remplacée par la feuille simple.
  useEffect(() => {
    const timer = setTimeout(() => {
      if (animatedIndex.value < 0) onStuck();
    }, SHEET_BACKSTOP_MS);
    return () => clearTimeout(timer);
    // Une seule échéance, à l'ouverture.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const firstKey = useRef(true);
  useEffect(() => {
    if (firstKey.current) {
      firstKey.current = false;
      return;
    }
    sheetRef.current?.snapToIndex(1);
  }, [openKey]);

  const collapsedNow = useRef(collapsed);
  collapsedNow.current = collapsed;
  const toggle = useCallback(() => sheetRef.current?.snapToIndex(collapsedNow.current ? 1 : 0), []);
  const renderHandle = useCallback(() => <Handle testID={testID} collapsed={collapsed} onToggle={toggle} />, [testID, toggle, collapsed]);

  const peekBlock = (
    <View
      style={[{ gap: parts.gap }, bottomPeek ? { marginTop: parts.gap } : null]}
      onLayout={(event: LayoutChangeEvent) => {
        const { y, height } = event.nativeEvent.layout;
        // Le haut gardé : la poignée, ce bloc, puis l'espacement avant le suivant. En bas de la
        // feuille, le bloc seul, et le contenu remonte de sa position.
        setPeekHeight(Math.round(HANDLE_HEIGHT + (bottomPeek ? 0 : y) + height + parts.gap));
        peekOffset.value = bottomPeek ? y : 0;
      }}
    >
      {peek}
    </View>
  );
  const body = (
    <Animated.View
      testID={testID ? `${testID}-body` : undefined}
      accessibilityElementsHidden={collapsed}
      importantForAccessibility={collapsed ? 'no-hide-descendants' : 'auto'}
      style={[{ gap: parts.gap }, bottomPeek ? null : { marginTop: parts.gap }, fadeStyle]}
    >
      {children}
    </Animated.View>
  );

  return (
    <View
      testID={testID}
      style={StyleSheet.absoluteFill}
      pointerEvents="box-none"
      onLayout={(event: LayoutChangeEvent) => {
        setContainerHeight(event.nativeEvent.layout.height);
        frameHeight.value = event.nativeEvent.layout.height;
      }}
    >
      {/* Rendue tout de suite : la hauteur mesurée ne sert qu'à dire ce qui est couvert. */}
      <BottomSheet
          ref={sheetRef}
          index={1}
          snapPoints={[peekHeight]}
          enableDynamicSizing
          maxDynamicContentSize={containerHeight > 0 ? Math.round(containerHeight * MAX_SHARE) : undefined}
          animateOnMount={false}
          overrideReduceMotion={ReduceMotion.System}
          animatedIndex={animatedIndex}
          animatedPosition={animatedPosition}
          enablePanDownToClose={false}
          onAnimate={(_from, to, _fromPosition, toPosition) => {
            setCollapsed(to === 0);
            report(toPosition);
          }}
          onChange={(index, position) => {
            setCollapsed(index === 0);
            report(position);
          }}
          style={parts.shadow}
          backgroundStyle={parts.background}
          handleComponent={renderHandle}
        >
          <BottomSheetScrollView contentContainerStyle={[parts.content, styles.noTopPadding]}>
            <Animated.View style={shiftStyle}>
              {bottomPeek ? body : null}
              {peekBlock}
              {bottomPeek ? null : body}
            </Animated.View>
          </BottomSheetScrollView>
        </BottomSheet>
    </View>
  );
}

/**
 * La feuille simple : sans bibliothèque ni animation, posée au bas de l'écran par-dessus la carte.
 * La poignée la baisse et la remonte d'un appui. Le téléphone sans animations, ou la feuille animée
 * qui n'a pas pris sa place, aboutissent ici -- jamais à une feuille hors de l'écran.
 */
function StaticSheet({ peek, peekPlacement = 'top', children, style, openKey, onCover, coverValue, testID }: Props) {
  const styles = useStyles();
  useLocale();
  const [collapsed, setCollapsed] = useState(false);
  const parts = splitStyle(style);
  const firstKey = useRef(true);
  useEffect(() => {
    if (firstKey.current) {
      firstKey.current = false;
      return;
    }
    setCollapsed(false);
  }, [openKey]);
  const staticBody = collapsed ? null : (
    <View
      testID={testID ? `${testID}-body` : undefined}
      importantForAccessibility="auto"
      style={[{ gap: parts.gap }, peekPlacement === 'bottom' ? null : { marginTop: parts.gap }]}
    >
      {children}
    </View>
  );
  return (
    <View
      testID={testID}
      style={[styles.staticSheet, parts.shadow, parts.background, parts.content, styles.noTopPadding]}
      onLayout={(event: LayoutChangeEvent) => {
        onCover?.(event.nativeEvent.layout.height);
        if (coverValue) coverValue.value = event.nativeEvent.layout.height;
      }}
    >
      <Handle testID={testID} collapsed={collapsed} onToggle={() => setCollapsed((value) => !value)} />
      {peekPlacement === 'bottom' ? staticBody : null}
      <View
        testID={testID ? `${testID}-static` : undefined}
        style={[{ gap: parts.gap }, peekPlacement === 'bottom' && !collapsed ? { marginTop: parts.gap } : null]}
      >
        {peek}
      </View>
      {peekPlacement === 'bottom' ? null : staticBody}
    </View>
  );
}

function Handle({ testID, collapsed, onToggle }: { testID?: string; collapsed: boolean; onToggle: () => void }) {
  const styles = useStyles();
  useLocale();
  return (
    <Pressable
      testID={testID ? `${testID}-handle` : undefined}
      accessibilityRole="button"
      accessibilityLabel={collapsed ? t('Agrandir le panneau') : t('Réduire le panneau')}
      accessibilityState={{ expanded: !collapsed }}
      accessibilityActions={[{ name: 'activate' }]}
      onAccessibilityAction={onToggle}
      onPress={onToggle}
      hitSlop={8}
      style={styles.handleZone}
    >
      <View style={styles.handle} />
    </Pressable>
  );
}

const useStyles = makeStyles((c) => ({
  handleZone: { height: HANDLE_HEIGHT, alignItems: 'center', justifyContent: 'center' },
  handle: { width: 36, height: 4, borderRadius: 2, backgroundColor: c.borderStrong },
  noTopPadding: { paddingTop: 0 },
  staticSheet: { position: 'absolute', left: 0, right: 0, bottom: 0 },
}));
