// 镜头的固定朝向（主画面和叶片插片共用）：从南边略偏东看进屋，像 Virtual Families。
// 方位 YAW（从 +z 往 +x 转），俯角 PITCH。叶片插片按这个朝向正对镜头，换角度只改这里。
import * as THREE from 'three/webgpu';
export const YAW = 14 * Math.PI / 180, PITCH = 40 * Math.PI / 180;
export const CAM_OFF = new THREE.Vector3(Math.cos(PITCH) * Math.sin(YAW), Math.sin(PITCH), Math.cos(PITCH) * Math.cos(YAW)).multiplyScalar(45);
export const TO_CAM = CAM_OFF.clone().normalize();
