import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Layers, Box, Hash, ZoomIn, Info, Globe, Grid as GridIcon, MousePointer2, Rotate3D, Plus, Minus, Cuboid } from 'lucide-react';

/**
 * HILBERT CURVE LOGIC (2D)
 */
function rot(n, x, y, rx, ry) {
  if (ry === 0) {
    if (rx === 1) {
      x = n - 1 - x;
      y = n - 1 - y;
    }
    return [y, x];
  }
  return [x, y];
}

function d2xy(n, d) {
  let rx, ry, s, t = d;
  let x = 0;
  let y = 0;
  for (s = 1; s < n; s *= 2) {
    rx = 1 & (t / 2);
    ry = 1 & (t ^ rx);
    [x, y] = rot(s, x, y, rx, ry);
    x += s * rx;
    y += s * ry;
    t /= 4;
  }
  return { x, y };
}

function xy2d(n, x, y) {
  let rx, ry, s, d = 0;
  for (s = n / 2; s > 0; s /= 2) {
    rx = (x & s) > 0 ? 1 : 0;
    ry = (y & s) > 0 ? 1 : 0;
    d += s * s * ((3 * rx) ^ ry);
    [x, y] = rot(s, x, y, rx, ry);
  }
  return d;
}

/**
 * S2 / 3D PROJECTION LOGIC
 */
// Transform (face, u, v) to (x, y, z)
// u, v range from -1 to 1
// if projectToSphere is true, vector is normalized (pushed to sphere surface)
function faceUVtoXYZ(face, u, v, projectToSphere = true) {
  let x, y, z;
  switch (face) {
    case 0: x = 1; y = u; z = v; break;
    case 1: x = -u; y = 1; z = v; break;
    case 2: x = -u; y = -v; z = 1; break;
    case 3: x = -1; y = -v; z = -u; break;
    case 4: x = v; y = -1; z = -u; break;
    case 5: x = v; y = u; z = -1; break;
    default: x = 0; y = 0; z = 0;
  }
  
  if (projectToSphere) {
    const len = Math.sqrt(x*x + y*y + z*z);
    return { x: x/len, y: y/len, z: z/len };
  }
  return { x, y, z };
}

/**
 * THREE.JS LOADER HOOK
 */
const useThree = () => {
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (window.THREE) {
      setLoaded(true);
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js';
    script.onload = () => {
      setLoaded(true);
    };
    document.body.appendChild(script);
  }, []);
  return loaded;
};

/**
 * 3D VIEW COMPONENT (Handles both Globe and Cube modes)
 */
const ThreeView = ({ level, mode }) => {
  const containerRef = useRef(null);
  const isThreeLoaded = useThree();
  const sceneRef = useRef(null);
  const rendererRef = useRef(null);
  const cameraRef = useRef(null);
  const rootGroupRef = useRef(null);
  const curvesRef = useRef(null);
  
  // Mouse interaction state
  const isDragging = useRef(false);
  const previousMouse = useRef({ x: 0, y: 0 });

  // Init Three.js
  useEffect(() => {
    if (!isThreeLoaded || !containerRef.current) return;

    const THREE = window.THREE;
    const width = containerRef.current.clientWidth;
    const height = containerRef.current.clientHeight;

    // Scene
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0f172a'); // slate-900
    sceneRef.current = scene;

    // Camera
    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 100);
    camera.position.z = 4.5;
    cameraRef.current = camera;

    // Renderer
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(window.devicePixelRatio);
    containerRef.current.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    // Lights
    const ambientLight = new THREE.AmbientLight(0xffffff, 0.6);
    scene.add(ambientLight);
    const pointLight = new THREE.PointLight(0xffffff, 0.8);
    pointLight.position.set(5, 5, 5);
    scene.add(pointLight);

    // Root Group for Rotation
    const rootGroup = new THREE.Group();
    scene.add(rootGroup);
    rootGroupRef.current = rootGroup;

    // Base Sphere (The "Earth")
    // For 'cube' mode, we make it slightly smaller and transparent/wireframe to show it's inside
    const geometry = new THREE.SphereGeometry(0.95, 32, 32);
    const material = new THREE.MeshPhongMaterial({ 
      color: 0x1e293b, 
      emissive: 0x0f172a,
      shininess: 10,
      flatShading: false,
      transparent: true,
      opacity: 0.9
    });
    const globe = new THREE.Mesh(geometry, material);
    rootGroup.add(globe);

    // Container for curves
    const curvesGroup = new THREE.Group();
    rootGroup.add(curvesGroup);
    curvesRef.current = curvesGroup;

    // Animation Loop
    const animate = () => {
      requestAnimationFrame(animate);
      if (rendererRef.current && sceneRef.current && cameraRef.current) {
        // Slow auto rotation if not dragging
        if (!isDragging.current && rootGroupRef.current) {
          rootGroupRef.current.rotation.y += 0.002;
        }
        rendererRef.current.render(sceneRef.current, cameraRef.current);
      }
    };
    animate();

    // Handle Resize
    const handleResize = () => {
      if (!containerRef.current) return;
      const w = containerRef.current.clientWidth;
      const h = containerRef.current.clientHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      if (containerRef.current && renderer.domElement) {
        containerRef.current.removeChild(renderer.domElement);
      }
    };
  }, [isThreeLoaded]);

  // Update Geometry (Cube Box Helper + Curves)
  useEffect(() => {
    if (!isThreeLoaded || !rootGroupRef.current || !curvesRef.current) return;
    
    const THREE = window.THREE;
    const group = curvesRef.current;
    const root = rootGroupRef.current;
    
    // Clear old curves and box helpers
    while(group.children.length > 0){ 
      const child = group.children[0];
      if (child.geometry) child.geometry.dispose();
      if (child.material) child.material.dispose();
      group.remove(child); 
    }
    
    // Remove old box helper if exists in root
    const oldBox = root.getObjectByName("cubeFrame");
    if (oldBox) root.remove(oldBox);

    // If Cube Mode, add the Wireframe Box
    if (mode === 'cube') {
       const boxGeo = new THREE.BoxGeometry(2, 2, 2);
       const edges = new THREE.EdgesGeometry(boxGeo);
       const line = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: 0x475569 }));
       line.name = "cubeFrame";
       root.add(line);
    }

    const n = Math.pow(2, level);
    const totalCells = n * n;
    
    const faceColors = [
      0x3b82f6, // blue
      0x8b5cf6, // violet
      0xec4899, // pink
      0xef4444, // red
      0xf59e0b, // amber
      0x10b981  // emerald
    ];

    // Generate curve for each of the 6 faces
    for (let face = 0; face < 6; face++) {
      const points = [];
      
      for (let d = 0; d < totalCells; d++) {
        const pt2d = d2xy(n, d);
        
        // Normalize 2D grid coordinates to -1..1 range for UV
        // Center of cell: x + 0.5
        const u = (2 * (pt2d.x + 0.5) / n) - 1;
        const v = (2 * (pt2d.y + 0.5) / n) - 1;
        
        // If mode is cube, we DON'T project to sphere (keep on cube face)
        const projectToSphere = (mode === 'globe');
        const p3d = faceUVtoXYZ(face, u, v, projectToSphere);
        points.push(new THREE.Vector3(p3d.x, p3d.y, p3d.z));
      }

      const geometry = new THREE.BufferGeometry().setFromPoints(points);
      const material = new THREE.LineBasicMaterial({ 
        color: faceColors[face],
        linewidth: 2
      });
      const line = new THREE.Line(geometry, material);
      group.add(line);
    }

  }, [level, isThreeLoaded, mode]);

  // Interaction Handlers
  const onMouseDown = (e) => {
    isDragging.current = true;
    previousMouse.current = { x: e.clientX, y: e.clientY };
  };

  const onMouseMove = (e) => {
    if (!isDragging.current || !rootGroupRef.current) return;
    
    const deltaX = e.clientX - previousMouse.current.x;
    const deltaY = e.clientY - previousMouse.current.y;
    
    rootGroupRef.current.rotation.y += deltaX * 0.005;
    rootGroupRef.current.rotation.x += deltaY * 0.005;
    
    previousMouse.current = { x: e.clientX, y: e.clientY };
  };

  const onMouseUp = () => {
    isDragging.current = false;
  };

  if (!isThreeLoaded) return <div className="flex h-full items-center justify-center text-slate-500">Loading 3D Engine...</div>;

  return (
    <div 
      ref={containerRef} 
      className="w-full h-full cursor-move relative"
      onMouseDown={onMouseDown}
      onMouseMove={onMouseMove}
      onMouseUp={onMouseUp}
      onMouseLeave={onMouseUp}
    >
       <div className="absolute top-4 right-4 bg-slate-900/80 backdrop-blur border border-slate-700 px-3 py-2 rounded text-xs text-slate-300 pointer-events-none select-none z-10 text-right">
          <div className="font-bold mb-1">
            {mode === 'globe' ? 'Spherical Projection' : 'Cube Projection'}
          </div>
          {mode === 'globe' ? 'Curves projected onto Sphere' : 'Curves on Cube Faces'}
       </div>
    </div>
  );
};

/**
 * MAIN COMPONENT
 */
const App = () => {
  const [level, setLevel] = useState(2);
  const [hoveredCell, setHoveredCell] = useState(null);
  const [showCurve, setShowCurve] = useState(true);
  const [showGrid, setShowGrid] = useState(true);
  
  // Set default tab to 'concepts'
  const [activeTab, setActiveTab] = useState('concepts'); 

  // Constraints
  const MIN_LEVEL = 0;
  const MAX_LEVEL = 7; 

  const n = Math.pow(2, level);
  const totalCells = n * n;
  
  // 2D SVG Path
  const curvePath = useMemo(() => {
    if (!showCurve) return '';
    let path = '';
    for (let d = 0; d < totalCells; d++) {
      const point = d2xy(n, d);
      const px = point.x + 0.5;
      const py = point.y + 0.5;
      if (d === 0) path += `M ${px} ${py}`;
      else path += ` L ${px} ${py}`;
    }
    return path;
  }, [level, showCurve, n, totalCells]);

  const handleMouseMove = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const gridX = Math.floor((x / rect.width) * n);
    const gridY = Math.floor((y / rect.height) * n);
    const clampedX = Math.max(0, Math.min(n - 1, gridX));
    const clampedY = Math.max(0, Math.min(n - 1, gridY));
    const index = xy2d(n, clampedX, clampedY);
    setHoveredCell({
      x: clampedX,
      y: clampedY,
      index: index,
      binary: index.toString(2).padStart(level * 2, '0')
    });
  };

  const tabs = [
    { id: 'concepts', label: '1. Concepts', icon: Info },
    { id: 'visualizer', label: '2. 2D Face', icon: GridIcon },
    { id: 'cube', label: '3. Cube Projection', icon: Cuboid },
    { id: 'globe', label: '4. 3D Globe', icon: Globe },
  ];

  return (
    <div className="flex flex-col h-screen bg-slate-900 text-slate-100 font-sans overflow-hidden">
      {/* Header */}
      <header className="flex items-center justify-between px-6 py-4 bg-slate-800 border-b border-slate-700 shadow-sm z-10 shrink-0">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-blue-600 rounded-lg">
            <Rotate3D className="w-5 h-5 text-white" />
          </div>
          <h1 className="text-xl font-bold tracking-tight">Google S2 Geometry Viz</h1>
        </div>
        <div className="flex gap-2">
          {tabs.map(tab => (
            <button 
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 px-3 py-2 text-sm font-medium rounded-md transition-colors ${
                activeTab === tab.id 
                  ? 'bg-blue-600 text-white' 
                  : 'text-slate-400 hover:text-white hover:bg-slate-700'
              }`}
            >
              <tab.icon className="w-4 h-4" />
              {tab.label}
            </button>
          ))}
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 flex overflow-hidden">
        
        {/* Left Sidebar (Shared controls for visualizers) */}
        {activeTab !== 'concepts' && (
          <div className="w-80 md:w-96 flex flex-col bg-slate-900 border-r border-slate-800 p-6 overflow-y-auto z-10 shadow-xl shrink-0">
            <div className="mb-8">
              <div className="flex justify-between items-center mb-4">
                <label className="text-sm font-semibold text-slate-300 uppercase tracking-wider flex items-center gap-2">
                  <Layers className="w-4 h-4" />
                  S2 Level: <span className="text-blue-400 text-lg">{level}</span>
                </label>
                <span className="text-xs text-slate-500">
                  {Math.pow(4, level) * (activeTab === 'visualizer' ? 1 : 6)} Cells
                </span>
              </div>
              
              <div className="flex items-center gap-3">
                <button
                  onClick={() => setLevel(Math.max(MIN_LEVEL, level - 1))}
                  disabled={level === MIN_LEVEL}
                  className="w-8 h-8 flex items-center justify-center rounded-full bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white disabled:opacity-50 disabled:cursor-not-allowed transition-colors border border-slate-700"
                  aria-label="Decrease Level"
                >
                  <Minus size={20} className="text-slate-300" />
                </button>
                
                <input
                  type="range"
                  min={MIN_LEVEL}
                  max={MAX_LEVEL}
                  value={level}
                  onChange={(e) => setLevel(parseInt(e.target.value))}
                  className="flex-1 h-2 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-blue-500"
                />

                <button
                  onClick={() => setLevel(Math.min(MAX_LEVEL, level + 1))}
                  disabled={level === MAX_LEVEL}
                  className="w-8 h-8 flex items-center justify-center rounded-full bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white disabled:opacity-50 disabled:cursor-not-allowed transition-colors border border-slate-700"
                  aria-label="Increase Level"
                >
                  <Plus size={20} className="text-slate-300" />
                </button>
              </div>

              <p className="text-xs text-slate-400 mt-3 leading-relaxed">
                {activeTab === 'visualizer' && "Higher levels subdivide the 2D quadtree grid."}
                {activeTab === 'globe' && "Curves are projected onto the spherical surface."}
                {activeTab === 'cube' && "Curves are drawn on the flat cube faces surrounding the sphere."}
              </p>
            </div>

            {activeTab === 'visualizer' && (
              <>
                <div className="mb-8 space-y-3">
                  <label className="flex items-center gap-3 p-3 rounded-lg bg-slate-800/50 hover:bg-slate-800 cursor-pointer transition-colors border border-slate-700/50">
                    <input type="checkbox" checked={showCurve} onChange={(e) => setShowCurve(e.target.checked)} className="w-4 h-4 rounded border-slate-600 text-blue-600 bg-slate-700" />
                    <span className="text-sm font-medium">Show Hilbert Curve</span>
                  </label>
                  <label className="flex items-center gap-3 p-3 rounded-lg bg-slate-800/50 hover:bg-slate-800 cursor-pointer transition-colors border border-slate-700/50">
                    <input type="checkbox" checked={showGrid} onChange={(e) => setShowGrid(e.target.checked)} className="w-4 h-4 rounded border-slate-600 text-blue-600 bg-slate-700" />
                    <span className="text-sm font-medium">Show Grid Lines</span>
                  </label>
                </div>

                <div className="bg-slate-800 rounded-xl p-5 border border-slate-700 shadow-lg">
                  <h3 className="text-sm font-semibold text-slate-300 mb-4 flex items-center gap-2">
                    <MousePointer2 className="w-4 h-4" />
                    Cell Inspector
                  </h3>
                  {hoveredCell ? (
                    <div className="space-y-4">
                      <div>
                        <span className="text-xs text-slate-500 uppercase tracking-wider block mb-1">Index</span>
                        <div className="text-2xl font-mono text-white">{hoveredCell.index}</div>
                      </div>
                      <div>
                        <span className="text-xs text-slate-500 uppercase tracking-wider block mb-1">Binary Token</span>
                        <div className="font-mono text-emerald-400 bg-slate-900/50 p-2 rounded border border-slate-700/50 break-all text-sm">
                          {hoveredCell.binary}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="h-32 flex flex-col items-center justify-center text-slate-500 text-center text-sm">
                      <ZoomIn className="w-8 h-8 mb-2 opacity-50" />
                      Hover grid to inspect
                    </div>
                  )}
                </div>
              </>
            )}

            {(activeTab === 'globe' || activeTab === 'cube') && (
              <div className="bg-slate-800/50 p-4 rounded-xl border border-slate-700/50 text-sm text-slate-300 space-y-4">
                <p>
                  <strong className="text-white">6 Faces:</strong> S2 projects the earth onto a cube. Each face has its own Hilbert curve.
                </p>
                <div className="grid grid-cols-3 gap-2 text-xs text-center font-mono">
                  <div className="p-1 rounded bg-blue-500/20 text-blue-300 border border-blue-500/30">Face 0</div>
                  <div className="p-1 rounded bg-violet-500/20 text-violet-300 border border-violet-500/30">Face 1</div>
                  <div className="p-1 rounded bg-pink-500/20 text-pink-300 border border-pink-500/30">Face 2</div>
                  <div className="p-1 rounded bg-red-500/20 text-red-300 border border-red-500/30">Face 3</div>
                  <div className="p-1 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30">Face 4</div>
                  <div className="p-1 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">Face 5</div>
                </div>
                {activeTab === 'cube' ? (
                   <p className="pt-2 border-t border-slate-700/50">
                     <span className="text-blue-400 font-bold">Projection View:</span> This shows the Sphere (Earth) inside the Cube. Notice how the Hilbert curves are straight lines on the Cube faces. The final step of S2 projects these flat points onto the sphere surface.
                   </p>
                ) : (
                  <p className="pt-2 border-t border-slate-700/50">
                    As you increase the level, notice how the curve preserves locality—it fills the space completely without crossing itself.
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {/* Right Side Content Area */}
        <div className="flex-1 bg-slate-950 flex flex-col relative overflow-hidden">
          
          {/* 3D GLOBE / CUBE VIEW */}
          {activeTab === 'globe' && (
            <ThreeView level={level} mode="globe" />
          )}

          {activeTab === 'cube' && (
             <ThreeView level={level} mode="cube" />
          )}

          {/* 2D VISUALIZER VIEW */}
          {activeTab === 'visualizer' && (
            <div className="flex-1 flex items-center justify-center p-8">
              <div className="relative aspect-square h-full max-h-[800px] w-full max-w-[800px] bg-slate-900 border-2 border-slate-700 shadow-2xl rounded-sm overflow-hidden select-none">
                <svg 
                  viewBox={`0 0 ${n} ${n}`} 
                  className="w-full h-full block absolute inset-0 z-10 cursor-crosshair"
                  onMouseMove={handleMouseMove}
                  onMouseLeave={() => setHoveredCell(null)}
                  preserveAspectRatio="none"
                >
                  {showGrid && (
                    <g stroke="#334155" strokeWidth={0.02}>
                      {Array.from({ length: n + 1 }).map((_, i) => (
                        <React.Fragment key={i}>
                          <line x1={i} y1={0} x2={i} y2={n} />
                          <line x1={0} y1={i} x2={n} y2={i} />
                        </React.Fragment>
                      ))}
                    </g>
                  )}
                  {showCurve && (
                    <>
                      <defs>
                        <linearGradient id="hilbertGradient" x1="0%" y1="0%" x2="100%" y2="0%">
                          <stop offset="0%" stopColor="#3b82f6" />
                          <stop offset="50%" stopColor="#8b5cf6" />
                          <stop offset="100%" stopColor="#ec4899" />
                        </linearGradient>
                      </defs>
                      <path d={curvePath} fill="none" stroke="url(#hilbertGradient)" strokeWidth={0.15} strokeLinecap="round" strokeLinejoin="round" className="drop-shadow-lg opacity-80" />
                    </>
                  )}
                  {hoveredCell && (
                    <rect x={hoveredCell.x} y={hoveredCell.y} width="1" height="1" fill="white" fillOpacity="0.2" stroke="white" strokeWidth={0.05} />
                  )}
                </svg>
                <div className="absolute top-4 right-4 bg-slate-900/80 backdrop-blur border border-slate-700 px-3 py-1 rounded text-xs text-slate-400 pointer-events-none">
                  Face 0 Projection (2D)
                </div>
              </div>
            </div>
          )}

          {/* CONCEPTS VIEW */}
          {activeTab === 'concepts' && (
            <div className="flex-1 overflow-y-auto p-8 md:p-12">
               <div className="max-w-3xl mx-auto space-y-12 text-slate-300">
                 <section>
                   <h2 className="text-3xl font-bold text-white mb-6">How S2 Works</h2>
                   <p className="text-lg leading-relaxed mb-4">
                     The S2 Geometry Library is a spherical geometry library that is very useful for spatial indexing. It works by decomposing the sphere (Earth) into a hierarchy of cells.
                   </p>
                   <div className="grid md:grid-cols-3 gap-6 mt-8">
                     <div className="bg-slate-800 p-6 rounded-xl border border-slate-700">
                       <div className="w-10 h-10 bg-blue-900/50 text-blue-400 rounded-lg flex items-center justify-center mb-4 font-bold text-xl">1</div>
                       <h3 className="text-white font-semibold mb-2">Sphere to Cube</h3>
                       <p className="text-sm text-slate-400">
                         The Earth is projected onto a cube with 6 faces. This minimizes distortion compared to a single flat map. Each face has its own coordinate system.
                       </p>
                     </div>
                     <div className="bg-slate-800 p-6 rounded-xl border border-slate-700">
                       <div className="w-10 h-10 bg-purple-900/50 text-purple-400 rounded-lg flex items-center justify-center mb-4 font-bold text-xl">2</div>
                       <h3 className="text-white font-semibold mb-2">Quadtree Hierarchy</h3>
                       <p className="text-sm text-slate-400">
                         Each face is recursively divided into 4 smaller cells. This creates a hierarchy where you can refer to a large region or a tiny point just by changing the "level".
                       </p>
                     </div>
                     <div className="bg-slate-800 p-6 rounded-xl border border-slate-700">
                       <div className="w-10 h-10 bg-pink-900/50 text-pink-400 rounded-lg flex items-center justify-center mb-4 font-bold text-xl">3</div>
                       <h3 className="text-white font-semibold mb-2">Hilbert Curve</h3>
                       <p className="text-sm text-slate-400">
                         Cells are numbered using a space-filling Hilbert curve. This keeps 1D indices close if the 2D/3D points are close.
                       </p>
                     </div>
                   </div>
                 </section>

                 <section className="bg-slate-800/50 p-8 rounded-2xl border border-slate-700/50">
                   <h3 className="text-2xl font-bold text-white mb-4">Why the Hilbert Curve?</h3>
                   <ul className="space-y-4">
                     <li className="flex gap-4">
                       <Hash className="w-6 h-6 text-emerald-400 shrink-0" />
                       <div>
                         <strong className="text-white block">Locality Preserving</strong>
                         Two points that are close in the 1D index are always neighbors in space. This makes database lookups incredibly fast.
                       </div>
                     </li>
                   </ul>
                 </section>
               </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
};

export default App;