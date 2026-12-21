import { useLoader, useThree } from "@react-three/fiber";
import { useMemo } from "react";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { KTX2Loader } from "three/addons/loaders/KTX2Loader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import type { RobotWeapon } from "../../../character-controller/rifle/weapons";
import { ROBOT_ROOT, robotRig, robotURL, type RobotLOD } from "./robot-rig";

let loader: GLTFLoader | undefined;
export function useRobotAsset(lod: RobotLOD) {
  const gl = useThree(s => s.gl);
  // The canvas has already initialized its WebGPU or WebGL2 backend.
  if (!loader) {
    const textures = new KTX2Loader().setTranscoderPath(ROBOT_ROOT + "basis/").setWorkerLimit(2).detectSupport(gl);
    loader = new GLTFLoader().setKTX2Loader(textures).setMeshoptDecoder(MeshoptDecoder);
  }
  return useLoader(loader, robotURL(lod));
}

export function useRobotRig(weapon?: RobotWeapon) {
  const { scene, animations } = useRobotAsset(1);
  return useMemo(() => robotRig(scene, animations, weapon), [scene, animations, weapon]);
}
