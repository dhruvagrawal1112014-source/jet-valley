// One sun, soft shadows and an environment map taken from the computed sky.
import * as THREE from 'three';
import { SUN_DIR, SUN_LIGHT, SKY_GLSL, skyUniforms } from './sky.js';

// The sky with hills and lit ground below it, prefiltered for reflections and ambient light.
// The sun disc is left out because the directional light already supplies it.
function environment(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer), scene = new THREE.Scene();
  const sky = new THREE.Mesh(new THREE.SphereGeometry(50, 64, 48), new THREE.ShaderMaterial({
    side: THREE.BackSide, uniforms: skyUniforms(),
    vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
    fragmentShader: `varying vec3 d; ${SKY_GLSL}
      void main() {
        vec3 n = normalize(d);
        float az = atan(n.z, n.x);
        float ridge = .15 + .05 * sin(az * 3.) + .03 * sin(az * 7. + 1.) + .015 * sin(az * 17.);
        vec3 ground = (skyLight + sunLight * .09) / 3.1416;
        vec3 land = ground * mix(vec3(.13, .15, .10), vec3(.28, .27, .26), smoothstep(-.1, .2, n.y));
        vec3 c = mix(land, skyColor(n), smoothstep(ridge - .02, ridge + .02, n.y));
        gl_FragColor = vec4(c, 1.);
      }`,
  }));
  scene.add(sky);
  return () => pmrem.fromScene(scene, 0, 0.1, 100);
}

export class Lighting {
  constructor(scene, renderer, mapSize) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene = scene;
    this.make = environment(renderer);
    this.refresh();
    const power = Math.max(...SUN_LIGHT.toArray());
    const sun = this.sun = new THREE.DirectionalLight(new THREE.Color(...SUN_LIGHT.clone().divideScalar(power).toArray()), power);
    sun.castShadow = true;
    sun.shadow.mapSize.set(mapSize, mapSize);
    sun.shadow.radius = 4;
    sun.shadow.normalBias = 0.35;
    sun.shadow.bias = -0.0002;
    Object.assign(sun.shadow.camera, { left: -190, right: 190, top: 190, bottom: -190, near: 1, far: 2400 });
    scene.add(sun, sun.target);
    this.texel = 380 / mapSize;
    // Light-space axes, used to move the shadow map in whole texels so edges do not crawl.
    this.right = new THREE.Vector3(0, 1, 0).cross(SUN_DIR).normalize();
    this.up = SUN_DIR.clone().cross(this.right);
    this.center = new THREE.Vector3();
  }

  // A new picture of the sky for reflections, after the weather has changed.
  refresh() {
    const old = this.map;
    this.map = this.make();
    this.scene.environment = this.map.texture;
    old?.dispose();
  }
  tint(flash) {
    const power = Math.max(...SUN_LIGHT.toArray());
    this.sun.color.setRGB(SUN_LIGHT.x / power, SUN_LIGHT.y / power, SUN_LIGHT.z / power, THREE.LinearSRGBColorSpace);
    this.sun.intensity = power;
    this.scene.environmentIntensity = 1 + flash * 5;
  }

  update(jet) {
    const c = this.center.set(-Math.sin(jet.yaw), 0, -Math.cos(jet.yaw)).multiplyScalar(110 * jet.stunts.ahead).add(jet.position);
    for (const axis of [this.right, this.up]) {
      const d = c.dot(axis);
      c.addScaledVector(axis, Math.round(d / this.texel) * this.texel - d);
    }
    this.sun.target.position.copy(c);
    this.sun.position.copy(c).addScaledVector(SUN_DIR, 1200);
  }
}
