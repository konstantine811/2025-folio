/** Editor stand-in for an enemy: where it starts and which way it faces (+Z). */
export function EnemyMarker({ selected, selectionColor }: { selected: boolean; selectionColor: string }) {
  const color = selected ? selectionColor : "#ef4444";
  return (
    <group>
      <mesh position={[0, 0.9, 0]}>
        <capsuleGeometry args={[0.35, 1.1, 4, 12]} />
        <meshBasicMaterial color={color} transparent opacity={0.4} depthWrite={false} />
      </mesh>
      <mesh position={[0, 0.9, 0.55]} rotation={[Math.PI / 2, 0, 0]}>
        <coneGeometry args={[0.16, 0.35, 12]} />
        <meshBasicMaterial color={color} />
      </mesh>
      <mesh position={[0, 0.01, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
        <ringGeometry args={[0.42, 0.5, 32]} />
        <meshBasicMaterial color={color} />
      </mesh>
    </group>
  );
}
