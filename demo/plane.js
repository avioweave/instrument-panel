// plane.js - a toy airplane: a few boxes for a model and a few lines of "flight model".
//
// This is NOT a real flight simulator. It only has to move believably enough to make the gauges interesting:
// throttle sets the speed, the nose pitches up or down, banking turns the plane, and the plane lifts off
// once it is fast enough.
import * as THREE from 'three';

const KNOTS = 1.94384;          // 1 metre per second = 1.94384 knots
const FEET = 3.28084;           // 1 metre = 3.28084 feet
const LIFTOFF_KT = 55;          // below this speed the plane stays on the runway

export function makePlaneModel() {
  // Built from boxes so you can see how it's put together; the nose points toward -Z (three.js "forward").
  const white = new THREE.MeshLambertMaterial({ color: 0xf2f2f2 });
  const red = new THREE.MeshLambertMaterial({ color: 0xc8202a });
  const plane = new THREE.Group();
  const box = (w, h, d, x, y, z, mat) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    plane.add(m);
  };
  box(1.2, 1.3, 7, 0, 1.4, 0, white);        // body
  box(11, 0.15, 1.5, 0, 2.2, -0.6, white);   // wing on top (a "high-wing" trainer)
  box(3.6, 0.12, 1, 0, 1.6, 3.2, white);     // tail plane
  box(0.12, 1.4, 1, 0, 2.3, 3.2, red);       // fin
  box(0.2, 1.6, 0.15, 0, 1.4, -3.6, red);    // propeller
  return plane;
}

// Everything the gauges need lives in this plain object (see gauges.js).
export function makeFlight() {
  return {
    x: 0, z: 150, altitudeM: 0,   // position in metres (z grows toward the south, like three.js)
    speed: 0,                     // metres per second
    throttle: 0,                  // 0 .. 1
    pitch: 0, roll: 0,            // degrees
    heading: 360,                 // degrees; 360 = north, the runway points north
    onGround: true,
    // values shown by the gauges
    airspeed: 0, altitude: 0, verticalSpeed: 0, turnRate: 0, slip: 0,
    headingBug: 360, baro: 29.92,
  };
}

// controls = { throttle: -1..1, pitch: -1..1, roll: -1..1 } from the keyboard (see main.js)
export function stepFlight(f, controls, dt, groundHeight = 0) {
  f.throttle = Math.min(1, Math.max(0, f.throttle + controls.throttle * dt * 0.5));

  // Speed creeps toward a target set by the throttle; climbing costs speed, diving adds it.
  const targetSpeed = f.throttle * 60 - f.pitch * 0.6;          // about 115 knots at full power, level
  f.speed += (targetSpeed - f.speed) * dt * 0.25;
  f.speed = Math.max(0, f.speed);

  if (f.onGround) {
    f.roll = 0;
    f.pitch = Math.max(0, f.pitch + controls.pitch * dt * 10);  // you can only lift the nose
    if (f.airspeed < LIFTOFF_KT) f.pitch = Math.min(f.pitch, 2);
    if (f.airspeed >= LIFTOFF_KT && f.pitch > 5) f.onGround = false;
  } else {
    f.pitch = Math.min(20, Math.max(-20, f.pitch + controls.pitch * dt * 15));
    f.roll = Math.min(45, Math.max(-45, f.roll + controls.roll * dt * 30));
    if (!controls.roll) f.roll *= 1 - dt * 0.3;                // let go and the wings slowly level
  }

  // Banking turns the plane: steeper bank, faster turn (the real formula: rate = g * tan(bank) / speed).
  const turnRate = f.onGround ? 0 : (9.81 * Math.tan(f.roll * Math.PI / 180) / Math.max(f.speed, 20)) * 180 / Math.PI;
  f.heading = ((f.heading + turnRate * dt) % 360 + 360) % 360 || 360;

  // Move along the heading. three.js: north is -Z, east is +X.
  const climb = f.onGround ? 0 : f.speed * Math.sin(f.pitch * Math.PI / 180);
  const rad = f.heading * Math.PI / 180;
  f.x += Math.sin(rad) * f.speed * dt;
  f.z -= Math.cos(rad) * f.speed * dt;
  f.altitudeM += climb * dt;
  if (f.altitudeM <= groundHeight) {                           // back on the ground (or a firm "landing")
    f.altitudeM = groundHeight;
    if (!f.onGround) { f.onGround = true; f.pitch = Math.max(0, f.pitch); }
  }

  // What the gauges show
  f.airspeed = f.speed * KNOTS;
  f.altitude = 600 + f.altitudeM * FEET;                       // our made-up airport sits 600 ft above sea level
  f.verticalSpeed += (climb * FEET * 60 - f.verticalSpeed) * Math.min(1, dt * 2);   // smoothed, like the real needle
  f.turnRate = turnRate;
  f.slip = controls.roll && !f.onGround ? -controls.roll * 0.3 : 0;   // a little uncoordinated while rolling
}

// Put the 3D model where the flight model says the plane is.
export function placeModel(model, f) {
  model.position.set(f.x, f.altitudeM, f.z);
  // Order matters: turn to the heading first, then pitch, then roll (YXZ).
  model.rotation.set(f.pitch * Math.PI / 180, -f.heading * Math.PI / 180, -f.roll * Math.PI / 180, 'YXZ');
}
