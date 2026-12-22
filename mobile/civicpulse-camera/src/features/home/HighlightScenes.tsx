import Svg, { Circle, Ellipse, G, Path, Rect } from 'react-native-svg';

export type SceneKind = 'garbage' | 'pothole' | 'streetlight';

const tree = (x: number, y: number, r: number) => (
  <G key={`${x}-${y}`}>
    <Rect x={x - 3} y={y} width={6} height={110} fill="#5A4330" />
    <Circle cx={x} cy={y} r={r} fill="#2F6B32" />
    <Circle cx={x - r * 0.6} cy={y + r * 0.4} r={r * 0.7} fill="#3F8040" />
    <Circle cx={x + r * 0.6} cy={y + r * 0.3} r={r * 0.65} fill="#285C2C" />
  </G>
);

export default function HighlightScene({ kind, width, height }: { kind: SceneKind; width: number; height: number }) {
  return (
    <Svg width={width} height={height} viewBox="0 0 402 262" preserveAspectRatio="xMidYMid slice">
      <Rect width={402} height={262} fill={kind === 'streetlight' ? '#5F9BE0' : '#D8E8EE'} />
      {tree(30, 70, 55)}
      {tree(362, 85, 50)}
      {kind === 'garbage' && (
        <G>
          {tree(110, 40, 48)}
          {tree(300, 45, 55)}
          <Rect y={180} width={402} height={82} fill="#A9A7A0" />
          <Path d="M0 130H180M0 180H180" stroke="#26302B" strokeWidth={3} />
          {[10, 28, 46, 64, 82, 100, 118, 136, 154].map((x) => (
            <Path key={x} d={`M${x} 118V185`} stroke="#26302B" strokeWidth={3} />
          ))}
          <Path d="M208 108H338L325 236H221Z" fill="#2E6B45" />
          <Rect x={200} y={101} width={146} height={14} rx={4} fill="#3D8057" />
          <Path d="M232 125V220M314 125V220" stroke="#24573A" strokeWidth={5} />
          <Rect x={262} y={142} width={22} height={30} rx={8} fill="#D9C24A" />
          <Circle cx={230} cy={238} r={11} fill="#1C1F22" />
          <Circle cx={314} cy={238} r={11} fill="#1C1F22" />
          <Path d="M205 102Q200 68 232 72Q245 40 272 66Q305 38 318 72Q348 70 342 102Z" fill="#E6E9EC" />
          <Path d="M270 102Q262 62 296 60Q332 66 326 102Z" fill="#20252B" />
          <Ellipse cx={240} cy={88} rx={22} ry={16} fill="#9CC3DD" />
          <Path d="M135 238Q128 180 165 165L160 148L180 152L190 145L182 166Q222 182 212 238Q175 250 135 238Z" fill="#191D22" />
          <Path d="M186 240Q184 205 214 200Q244 210 236 242Z" fill="#2A3037" />
        </G>
      )}
      {kind === 'pothole' && (
        <G>
          <Rect y={120} width={402} height={142} fill="#7C9A62" />
          <Path d="M165 115H235L402 230V262H0V230Z" fill="#77797D" />
          <Path d="M200 125L196 165" stroke="#E8E6DA" strokeWidth={4} />
          <Path d="M90 205L130 180L200 188L270 178L310 212L255 240L150 238Z" fill="#3E3C3A" />
          <Ellipse cx={200} cy={214} rx={75} ry={18} fill="#8C7B66" />
        </G>
      )}
      {kind === 'streetlight' && (
        <G>
          <Path d="M225 262L218 80Q220 58 262 50" stroke="#A8A59C" strokeWidth={10} fill="none" />
          <Path d="M255 45Q290 25 325 40L318 55Q285 58 258 58Z" fill="#DDE1E4" />
          <Ellipse cx={294} cy={57} rx={20} ry={7} fill="#6D747C" />
        </G>
      )}
    </Svg>
  );
}
