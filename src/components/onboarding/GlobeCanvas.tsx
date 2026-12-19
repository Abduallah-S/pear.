import {
  useCallback,
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { geoDistance, geoOrthographic, geoPath } from 'd3-geo';
import type { LocationSuggestion } from '../../lib/discovery/types';
import worldLandUrl from '../../assets/maps/world-land.json?url';
import { pearMarker } from '../maps/pearMarker';

export interface GlobeCamera {
  center: [longitude: number, latitude: number];
  scale: number;
}

export interface GlobeCanvasHandle {
  getCamera: () => GlobeCamera;
  setCamera: (camera: GlobeCamera, animate?: boolean) => void;
  zoomBy: (delta: number) => void;
  cancelMotion: () => void;
}

interface GlobeCanvasProps {
  destination: LocationSuggestion | null;
  selectedPoint: LocationSuggestion | null;
  onFocusPoint: (point: LocationSuggestion) => void;
  onCameraSettled: (camera: GlobeCamera) => void;
  mapVisible: boolean;
}

const destinationIcon = pearMarker({ kind: 'destination' });
const candidateIcon = pearMarker({ kind: 'discovery-anchor' });
const destinationMarkup =
  typeof destinationIcon.options.html === 'string'
    ? destinationIcon.options.html
    : '';
const candidateMarkup =
  typeof candidateIcon.options.html === 'string'
    ? candidateIcon.options.html
    : '';
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

function wrappedLongitude(longitude: number) {
  return ((((longitude + 180) % 360) + 360) % 360) - 180;
}

function markerClass(icon: typeof destinationIcon) {
  return icon.options.className;
}

export const GlobeCanvas = forwardRef<GlobeCanvasHandle, GlobeCanvasProps>(
  function GlobeCanvas(
    {
      destination,
      selectedPoint,
      onFocusPoint,
      onCameraSettled,
      mapVisible,
    },
    ref,
  ) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const shellRef = useRef<HTMLDivElement>(null);
    const destinationPinRef = useRef<HTMLSpanElement>(null);
    const candidatePinRef = useRef<HTMLSpanElement>(null);
    const geometryRef = useRef<unknown>(null);
    const drawRef = useRef<() => void>(() => {});
    const cameraFrameRef = useRef(0);
    const momentumFrameRef = useRef(0);
    const cameraRef = useRef<GlobeCamera>({
      center: [16, 10],
      scale: 1,
    });
    const rotationRef = useRef<[number, number, number]>([-16, -10, 0]);
    const reportCameraRef = useRef(onCameraSettled);
    const focusPointRef = useRef(onFocusPoint);
    const dragRef = useRef({
      active: false,
      moved: false,
      startX: 0,
      startY: 0,
      lastX: 0,
      lastY: 0,
      time: 0,
      vx: 0,
      vy: 0,
    });
    const [isDragging, setIsDragging] = useState(false);

    useEffect(() => {
      reportCameraRef.current = onCameraSettled;
      focusPointRef.current = onFocusPoint;
    }, [onCameraSettled, onFocusPoint]);

    useEffect(() => {
      let active = true;
      void fetch(worldLandUrl)
        .then((response) => response.json())
        .then((worldLand: { coordinates: unknown }) => {
          if (!active) return;
          geometryRef.current = {
            type: 'MultiPolygon',
            coordinates: worldLand.coordinates,
          };
          if (canvasRef.current)
            canvasRef.current.dataset.geographyReady = 'true';
          drawRef.current();
        })
        .catch(() => {
          if (active) drawRef.current();
        });
      return () => {
        active = false;
      };
    }, []);

    useEffect(() => {
      const canvas = canvasRef.current;
      const shell = shellRef.current;
      if (!canvas || !shell) return;
      const canvasElement = canvas;
      const shellElement = shell;
      const context = canvasElement.getContext('2d');
      if (!context) return;
      const drawingContext: CanvasRenderingContext2D = context;
      const projection = geoOrthographic().clipAngle(90);
      const path = geoPath(projection, drawingContext);
      const resize = new ResizeObserver(scheduleDraw);
      let frame = 0;
      let width = 0;
      let height = 0;
      let dpr = 1;

      function paintMarker(
        element: HTMLSpanElement | null,
        location: LocationSuggestion | null,
        radius: number,
        center: [number, number],
      ) {
        if (!element || !location) {
          if (element) element.style.display = 'none';
          return;
        }
        const point = projection([location.lng, location.lat]);
        if (!point || geoDistance([location.lng, location.lat], center) > Math.PI / 2) {
          element.style.display = 'none';
          return;
        }
        element.style.display = 'block';
        element.style.left = `${point[0]}px`;
        element.style.top = `${point[1]}px`;
        element.style.width = `${Math.max(30, radius * 0.11)}px`;
        element.style.height = `${Math.max(38, radius * 0.135)}px`;
      }

      function draw() {
        const bounds = shellElement.getBoundingClientRect();
        width = bounds.width;
        height = bounds.height;
        dpr = Math.min(window.devicePixelRatio || 1, 2);
        const pixelWidth = Math.round(width * dpr);
        const pixelHeight = Math.round(height * dpr);
        if (canvasElement.width !== pixelWidth) canvasElement.width = pixelWidth;
        if (canvasElement.height !== pixelHeight) canvasElement.height = pixelHeight;
        drawingContext.setTransform(dpr, 0, 0, dpr, 0, 0);
        const radius = Math.min(width, height) * 0.42 * cameraRef.current.scale;
        projection
          .translate([width / 2, height / 2])
          .scale(radius)
          .rotate(rotationRef.current);
        drawingContext.clearRect(0, 0, width, height);

        const sphere = drawingContext.createRadialGradient(
          width * 0.41,
          height * 0.35,
          radius * 0.06,
          width / 2,
          height / 2,
          radius * 1.08,
        );
        sphere.addColorStop(0, '#eaf4f6');
        sphere.addColorStop(0.76, '#dceaf0');
        sphere.addColorStop(1, '#a9c6ce');
        drawingContext.beginPath();
        drawingContext.arc(width / 2, height / 2, radius, 0, Math.PI * 2);
        drawingContext.fillStyle = sphere;
        drawingContext.shadowColor = '#233d3430';
        drawingContext.shadowBlur = radius * 0.1;
        drawingContext.shadowOffsetY = radius * 0.05;
        drawingContext.fill();
        drawingContext.shadowColor = 'transparent';
        drawingContext.shadowBlur = 0;
        drawingContext.shadowOffsetY = 0;

        if (geometryRef.current) {
          drawingContext.beginPath();
          path(geometryRef.current as never);
          drawingContext.fillStyle = '#86a99c';
          drawingContext.fill();
          drawingContext.lineWidth = Math.max(0.55, radius / 460);
          drawingContext.strokeStyle = '#f8f8ee';
          drawingContext.stroke();
        }

        drawingContext.save();
        drawingContext.beginPath();
        drawingContext.arc(width / 2, height / 2, radius, 0, Math.PI * 2);
        drawingContext.clip();
        const shade = drawingContext.createRadialGradient(
          width * 0.41,
          height * 0.37,
          radius * 0.42,
          width * 0.55,
          height * 0.52,
          radius * 1.02,
        );
        shade.addColorStop(0, '#ffffff00');
        shade.addColorStop(0.7, '#26483d05');
        shade.addColorStop(1, '#193d372e');
        drawingContext.fillStyle = shade;
        drawingContext.fillRect(
          width / 2 - radius,
          height / 2 - radius,
          radius * 2,
          radius * 2,
        );
        drawingContext.restore();

        const center = projection.invert?.([width / 2, height / 2]);
        if (center && Number.isFinite(center[0]) && Number.isFinite(center[1])) {
          cameraRef.current.center = [wrappedLongitude(center[0]), center[1]];
        }
        paintMarker(
          destinationPinRef.current,
          destination,
          radius,
          cameraRef.current.center,
        );
        paintMarker(
          candidatePinRef.current,
          selectedPoint,
          radius,
          cameraRef.current.center,
        );
        frame = 0;
      }

      function scheduleDraw() {
        if (!frame) frame = requestAnimationFrame(draw);
      }

      resize.observe(shellElement);
      draw();
      drawRef.current = scheduleDraw;
      return () => {
        resize.disconnect();
        cancelAnimationFrame(frame);
        cancelAnimationFrame(cameraFrameRef.current);
        cancelAnimationFrame(momentumFrameRef.current);
        drawRef.current = () => {};
      };
    }, [destination, selectedPoint]);

    const readCamera = useCallback((): GlobeCamera => {
      return {
        center: [...cameraRef.current.center],
        scale: cameraRef.current.scale,
      };
    }, []);

    const cancelMotion = useCallback(() => {
      cancelAnimationFrame(cameraFrameRef.current);
      cancelAnimationFrame(momentumFrameRef.current);
    }, []);

    const animateCamera = useCallback((target: GlobeCamera, animate = true) => {
      cancelAnimationFrame(momentumFrameRef.current);
      cancelAnimationFrame(cameraFrameRef.current);
      const targetRotation: [number, number, number] = [
        -target.center[0],
        -target.center[1],
        0,
      ];
      const startRotation = rotationRef.current;
      const startScale = cameraRef.current.scale;
      const targetScale = Math.max(0.78, Math.min(1.42, target.scale));
      const finish = () => {
        cameraRef.current.scale = targetScale;
        rotationRef.current = targetRotation;
        drawRef.current();
        requestAnimationFrame(() => reportCameraRef.current(readCamera()));
      };
      if (!animate || reducedMotion.matches) {
        finish();
        return;
      }

      let started = 0;
      const duration = 620;
      const tick = (now: number) => {
        if (started === 0) started = now;
        const progress = Math.min(1, (now - started) / duration);
        const eased = 1 - Math.pow(1 - progress, 3);
        rotationRef.current = [
          startRotation[0] + (targetRotation[0] - startRotation[0]) * eased,
          startRotation[1] + (targetRotation[1] - startRotation[1]) * eased,
          0,
        ];
        cameraRef.current.scale =
          startScale + (targetScale - startScale) * eased;
        drawRef.current();
        if (progress < 1) cameraFrameRef.current = requestAnimationFrame(tick);
        else requestAnimationFrame(() => reportCameraRef.current(readCamera()));
      };
      cameraFrameRef.current = requestAnimationFrame(tick);
    }, [readCamera]);

    const zoomBy = useCallback((delta: number) => {
      animateCamera({
        ...readCamera(),
        scale: cameraRef.current.scale + delta,
      });
    }, [animateCamera, readCamera]);

    function focusPoint(point: LocationSuggestion) {
      cancelMotion();
      focusPointRef.current(point);
      animateCamera({ center: [point.lng, point.lat], scale: 1.12 });
    }

    useImperativeHandle(
      ref,
      () => ({
        getCamera: readCamera,
        setCamera: animateCamera,
        zoomBy,
        cancelMotion,
      }),
      [animateCamera, cancelMotion, readCamera, zoomBy],
    );

    useEffect(() => {
      if (!destination) return;
      cancelAnimationFrame(momentumFrameRef.current);
      animateCamera({
        center: [destination.lng, destination.lat],
        scale: 1.12,
      });
    }, [animateCamera, destination]);

    function pointAt(x: number, y: number): LocationSuggestion | null {
      const canvas = canvasRef.current;
      const shell = shellRef.current;
      if (!canvas || !shell) return null;
      const bounds = canvas.getBoundingClientRect();
      const localX = x - bounds.left;
      const localY = y - bounds.top;
      const radius = Math.min(bounds.width, bounds.height) * 0.42 * cameraRef.current.scale;
      if (Math.hypot(localX - bounds.width / 2, localY - bounds.height / 2) > radius)
        return null;
      const inverseProjection = geoOrthographic()
        .clipAngle(90)
        .translate([bounds.width / 2, bounds.height / 2])
        .scale(radius)
        .rotate(rotationRef.current);
      const coordinates = inverseProjection.invert?.([localX, localY]);
      if (!coordinates || !coordinates.every(Number.isFinite)) return null;
      const longitude = wrappedLongitude(coordinates[0]);
      const latitude = coordinates[1];
      return {
        id: `globe:${latitude.toFixed(5)},${longitude.toFixed(5)}`,
        label: `${latitude.toFixed(4)}, ${longitude.toFixed(4)}`,
        lat: latitude,
        lng: longitude,
      };
    }

    function onPointerDown(event: PointerEvent<HTMLCanvasElement>) {
      cancelMotion();
      event.currentTarget.setPointerCapture(event.pointerId);
      dragRef.current = {
        active: true,
        moved: false,
        startX: event.clientX,
        startY: event.clientY,
        lastX: event.clientX,
        lastY: event.clientY,
        time: event.timeStamp,
        vx: 0,
        vy: 0,
      };
      setIsDragging(true);
    }

    function onPointerMove(event: PointerEvent<HTMLCanvasElement>) {
      if (!dragRef.current.active) return;
      const shell = shellRef.current;
      if (!shell) return;
      const drag = dragRef.current;
      const dx = event.clientX - drag.lastX;
      const dy = event.clientY - drag.lastY;
      if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) > 4)
        drag.moved = true;
      const dt = Math.max(8, event.timeStamp - drag.time);
      const bounds = shell.getBoundingClientRect();
      const radius = Math.min(bounds.width, bounds.height) * 0.42 * cameraRef.current.scale;
      const longitudeDelta = (dx / radius) * 57.3;
      const latitudeDelta = -(dy / radius) * 57.3;
      rotationRef.current = [
        rotationRef.current[0] + longitudeDelta,
        Math.max(-89, Math.min(89, rotationRef.current[1] + latitudeDelta)),
        0,
      ];
      drag.vx = longitudeDelta * (16 / dt);
      drag.vy = latitudeDelta * (16 / dt);
      drag.lastX = event.clientX;
      drag.lastY = event.clientY;
      drag.time = event.timeStamp;
      drawRef.current();
    }

    function onPointerUp(event: PointerEvent<HTMLCanvasElement>, cancelled = false) {
      const drag = dragRef.current;
      if (!drag.active) return;
      drag.active = false;
      setIsDragging(false);
      if (cancelled) return;
      if (!drag.moved) {
        const point = pointAt(event.clientX, event.clientY);
        if (point) focusPoint(point);
        return;
      }
      if (reducedMotion.matches) {
        reportCameraRef.current(readCamera());
        return;
      }
      let vx = drag.vx;
      let vy = drag.vy;
      let previous = 0;
      const coast = (now: number) => {
        const dt = previous === 0 ? 16 : Math.min(32, now - previous);
        previous = now;
        const damping = Math.pow(0.94, dt / 16);
        vx *= damping;
        vy *= damping;
        if (Math.abs(vx) + Math.abs(vy) < 0.03) {
          reportCameraRef.current(readCamera());
          return;
        }
        rotationRef.current = [
          rotationRef.current[0] + vx * (dt / 16),
          Math.max(-89, Math.min(89, rotationRef.current[1] + vy * (dt / 16))),
          0,
        ];
        drawRef.current();
        momentumFrameRef.current = requestAnimationFrame(coast);
      };
      momentumFrameRef.current = requestAnimationFrame(coast);
    }

    function onKeyDown(event: KeyboardEvent<HTMLCanvasElement>) {
      const camera = readCamera();
      const rotation = rotationRef.current;
      const turn = 8;
      let next: [number, number, number] | undefined;
      if (event.key === 'ArrowLeft') next = [rotation[0] + turn, rotation[1], 0];
      if (event.key === 'ArrowRight') next = [rotation[0] - turn, rotation[1], 0];
      if (event.key === 'ArrowUp') next = [rotation[0], Math.max(-89, rotation[1] - turn), 0];
      if (event.key === 'ArrowDown') next = [rotation[0], Math.min(89, rotation[1] + turn), 0];
      if (next) {
        event.preventDefault();
        cancelMotion();
        rotationRef.current = next;
        drawRef.current();
        reportCameraRef.current(readCamera());
      } else if (event.key === '+' || event.key === '=') {
        event.preventDefault();
        zoomBy(0.12);
      } else if (event.key === '-') {
        event.preventDefault();
        zoomBy(-0.12);
      } else if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        focusPoint({
          id: `globe:${camera.center[1].toFixed(5)},${camera.center[0].toFixed(5)}`,
          label: `${camera.center[1].toFixed(4)}, ${camera.center[0].toFixed(4)}`,
          lat: camera.center[1],
          lng: camera.center[0],
        });
      }
    }

    return (
      <div className="globe-canvas-shell" ref={shellRef} inert={mapVisible}>
        <canvas
          ref={canvasRef}
          className="globe-canvas"
          role="application"
          aria-label="Interactive globe. Drag or use arrow keys to rotate. Use plus and minus to zoom. Press Enter to mark the center."
          aria-hidden={mapVisible}
          tabIndex={mapVisible ? -1 : 0}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={(event) => onPointerUp(event)}
          onPointerCancel={(event) => onPointerUp(event, true)}
          onWheel={(event) => {
            event.preventDefault();
            zoomBy(event.deltaY < 0 ? 0.08 : -0.08);
          }}
          onKeyDown={onKeyDown}
          style={{
            cursor: isDragging ? 'grabbing' : 'grab',
            touchAction: 'none',
          }}
        />
        <span
          ref={destinationPinRef}
          className={`${markerClass(destinationIcon)} globe-marker`}
          aria-hidden="true"
          dangerouslySetInnerHTML={{ __html: destinationMarkup }}
        />
        <span
          ref={candidatePinRef}
          className={`${markerClass(candidateIcon)} globe-marker`}
          aria-hidden="true"
          dangerouslySetInnerHTML={{ __html: candidateMarkup }}
        />
        <div className="globe-highlight" aria-hidden="true" />
      </div>
    );
  },
);

GlobeCanvas.displayName = 'GlobeCanvas';
