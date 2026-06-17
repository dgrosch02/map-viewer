import { useEffect, useRef, useState } from 'react';
import mapboxgl from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';
import birdIcon from './assets/bird_transparent_c2.png';
import droneIcon from './assets/drone_transparent_c2.png';

// TODO: Replace with your actual Mapbox access token
mapboxgl.accessToken = '';

const BIRD_LABELS = ['Bird', 'Eagle', 'Falcon', 'Hawk', 'Owl'];

// Builds a styled Mapbox marker element for a given detection label.
// Shared by both the live websocket feed and historical replay.
function makeMarkerEl(label) {
  const el = document.createElement('div');
  el.className = 'custom-marker';
  const isBird = BIRD_LABELS.includes(label);
  const isDrone = label === 'Drone';

  if (isBird || isDrone) {
    el.style.backgroundColor = '#ff0000';
    const icon = isBird ? birdIcon : droneIcon;
    el.style.WebkitMaskImage = `url(${icon})`;
    el.style.maskImage = `url(${icon})`;
    el.style.WebkitMaskSize = 'contain';
    el.style.maskSize = 'contain';
    el.style.WebkitMaskRepeat = 'no-repeat';
    el.style.maskRepeat = 'no-repeat';
    el.style.WebkitMaskPosition = 'center';
    el.style.maskPosition = 'center';
    el.style.filter = 'drop-shadow(0px 4px 6px rgba(0,0,0,0.6))';
    el.style.width = '70px';
    el.style.height = '70px';
  } else {
    el.style.backgroundColor = 'blue';
    el.style.width = '20px';
    el.style.height = '20px';
    el.style.borderRadius = '50%';
    el.style.border = '2px solid white';
    el.style.boxShadow = '0 0 10px rgba(0,0,0,0.5)';
  }
  return el;
}

// Trajectory line color by label.
const lineColor = (label) => (label === 'Drone' ? '#ff0000' : '#00aaff');

function MapView({ user, onSignOut }) {
  const mapContainer = useRef(null);
  const map = useRef(null);
  const markers = useRef({}); // Store marker instances by ID
  const paths = useRef({}); // Store trajectory coordinates by ID
  const [targets, setTargets] = useState({});
  const [isVideoExpanded, setIsVideoExpanded] = useState(false);
  const [useRealSensors, setUseRealSensors] = useState(false);
  const [isLiveCameraActive, setIsLiveCameraActive] = useState(false);

  // Historical sightings + filters
  const [mapReady, setMapReady] = useState(false);
  const [timeFilter, setTimeFilter] = useState('week'); // day | week | month | all
  const [typeFilter, setTypeFilter] = useState('all');  // all | bird | drone | animal
  const historyMarkers = useRef([]);   // mapbox Marker instances
  const historyLayerIds = useRef([]);  // line layer/source ids

  const [initialCoords] = useState({
    lat: 38.37804 + (Math.random() - 0.5) * 0.05,
    lon: -107.81867 + (Math.random() - 0.5) * 0.05
  });

  const sensorDataRef = useRef({
    lat: initialCoords.lat,
    lon: initialCoords.lon,
    alt: 10.0,
    heading: Math.random() * 360,
    pitch: 0.0,
    roll: 0.0
  });

  // Resize map when sidebar width changes
  useEffect(() => {
    if (map.current) {
      setTimeout(() => map.current.resize(), 300); // Wait for CSS transition
    }
  }, [isVideoExpanded]);

  const fileInputRef = useRef(null);
  const hiddenVideoRef = useRef(null);
  const displayVideoRef = useRef(null);
  const pcRef = useRef(null);
  const signalingWsRef = useRef(null);
  const userMarkerRef = useRef(null);

  // Tears down the current WebRTC session. Closing the signaling socket makes
  // the backend finalize (stamp end_time on) the current Sight, so the next
  // Analyze starts a clean, separate Sight.
  const endCurrentSession = () => {
    if (pcRef.current) {
      try { pcRef.current.close(); } catch { /* ignore */ }
      pcRef.current = null;
    }
    if (signalingWsRef.current) {
      try { signalingWsRef.current.close(); } catch { /* ignore */ }
      signalingWsRef.current = null;
    }
  };

  useEffect(() => {
    // 1. Initialize Mapbox (Centered on Colorado to match the video location)
    if (map.current) return;
    map.current = new mapboxgl.Map({
      container: mapContainer.current,
      style: 'mapbox://styles/mapbox/satellite-streets-v12',
      center: [initialCoords.lon, initialCoords.lat], // Longitude, Latitude
      zoom: 16,
      pitch: 45,
    });

    // Signal once the style is loaded so we can safely add historical layers
    map.current.on('load', () => setMapReady(true));

    // 2. Connect to Python WebSocket for Locations
    let ws = null;
    let reconnectTimeout = null;

    const connectWebSocket = () => {
      // Connect through Vite's proxy so HTTPS works properly without mixed content errors
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws/locations`;
      ws = new WebSocket(wsUrl);

      ws.onopen = () => console.log('Connected to Tracking Server');

      ws.onmessage = (event) => {
        const data = JSON.parse(event.data);

        // 3. Amplify movement by 10x relative to its first seen position
        if (!paths.current[data.id]) {
          paths.current[data.id] = {
            origin: [data.lon, data.lat],
            coordinates: [[data.lon, data.lat]]
          };
        } else {
          const origin = paths.current[data.id].origin;
          // Apply 10x multiplier to the delta
          const amplifiedLon = origin[0] + (data.lon - origin[0]) * 10;
          const amplifiedLat = origin[1] + (data.lat - origin[1]) * 10;

          data.lon = amplifiedLon;
          data.lat = amplifiedLat;

          paths.current[data.id].coordinates.push([amplifiedLon, amplifiedLat]);
        }

        // Update React state (to show a list in the sidebar)
        setTargets(prev => ({ ...prev, [data.id]: data }));

        // 4. Update or Create Mapbox Marker
        if (markers.current[data.id]) {
          // Move existing marker
          markers.current[data.id].setLngLat([data.lon, data.lat]);
        } else {
          // Create new marker immediately on the first point
          const el = makeMarkerEl(data.label);

          const newMarker = new mapboxgl.Marker(el)
            .setLngLat([data.lon, data.lat])
            .setPopup(new mapboxgl.Popup({ offset: 25 }).setText(`${data.label} - ${data.id} (Alt: ${data.alt.toFixed(1)}m)`))
            .addTo(map.current);

          markers.current[data.id] = newMarker;
        }

        // 5. Update or Create Trajectory Line (Requires at least 2 points)
        if (paths.current[data.id].coordinates.length >= 2) {
          const sourceId = `path-${data.id}`;
          if (!map.current.getSource(sourceId)) {
            map.current.addSource(sourceId, {
              type: 'geojson',
              data: {
                type: 'Feature',
                geometry: {
                  type: 'LineString',
                  coordinates: paths.current[data.id].coordinates
                }
              }
            });
            map.current.addLayer({
              id: `layer-${data.id}`,
              type: 'line',
              source: sourceId,
              layout: {
                'line-join': 'round',
                'line-cap': 'round'
              },
              paint: {
                'line-color': data.label === 'Drone' ? '#ff0000' : '#00aaff',
                'line-width': 4,
                'line-opacity': 0.8
              }
            });
          } else {
            map.current.getSource(sourceId).setData({
              type: 'Feature',
              geometry: {
                type: 'LineString',
                coordinates: paths.current[data.id].coordinates
              }
            });
          }
        }
      };

      ws.onclose = () => {
        console.log('Tracking Server disconnected. Reconnecting in 3 seconds...');
        reconnectTimeout = setTimeout(connectWebSocket, 3000);
      };

      ws.onerror = (error) => {
        console.error('WebSocket error:', error);
        ws.close();
      };
    };

    connectWebSocket();

    // 4. Add a green dot at the center of the map
    const userMarkerEl = document.createElement('div');
    userMarkerEl.className = 'user-marker';
    userMarkerEl.style.backgroundColor = '#00ff00';
    userMarkerEl.style.width = '20px';
    userMarkerEl.style.height = '20px';
    userMarkerEl.style.borderRadius = '50%';
    userMarkerEl.style.border = '2px solid white';
    userMarkerEl.style.boxShadow = '0 0 10px rgba(0,0,0,0.5)';

    // Add it to the map
    userMarkerRef.current = new mapboxgl.Marker(userMarkerEl)
      .setLngLat([initialCoords.lon, initialCoords.lat])
      .addTo(map.current);

    // Cleanup ONLY when the component actually unmounts for good
    return () => {
      clearTimeout(reconnectTimeout);
      // We do not close the websocket or remove the marker here,
      // because in React Strict Mode the map instance (map.current) is preserved.
    };
  }, []);

  // Load + render historical sightings whenever the map is ready or a filter changes
  useEffect(() => {
    if (!mapReady || !map.current) return;
    const m = map.current;
    let cancelled = false;

    const clearHistory = () => {
      historyMarkers.current.forEach((mk) => mk.remove());
      historyMarkers.current = [];
      historyLayerIds.current.forEach((id) => {
        if (m.getLayer(id)) m.removeLayer(id);
        if (m.getSource(id)) m.removeSource(id);
      });
      historyLayerIds.current = [];
    };

    const renderHistory = (sights) => {
      sights.forEach((sight) => {
        sight.instances.forEach((inst) => {
          const coords = inst.observations
            .filter((o) => o.lat != null && o.lon != null)
            .map((o) => [o.lon, o.lat]);
          if (coords.length === 0) return;

          // Marker at the object's last known position
          const last = coords[coords.length - 1];
          const el = makeMarkerEl(inst.label);
          el.style.opacity = '0.85';
          const when = inst.timestamp ? new Date(inst.timestamp).toLocaleString() : '';
          const popup = new mapboxgl.Popup({ offset: 25 }).setText(
            `${inst.label} — ${sight.title || (sight.uuid ? sight.uuid.slice(0, 8) : 'sight')}${when ? ` (${when})` : ''}`
          );
          const marker = new mapboxgl.Marker(el).setLngLat(last).setPopup(popup).addTo(m);
          historyMarkers.current.push(marker);

          // Trajectory line of where the object moved (lat/lon)
          if (coords.length >= 2) {
            const sourceId = `hist-line-${inst.id}`;
            m.addSource(sourceId, {
              type: 'geojson',
              data: { type: 'Feature', geometry: { type: 'LineString', coordinates: coords } },
            });
            m.addLayer({
              id: sourceId,
              type: 'line',
              source: sourceId,
              layout: { 'line-join': 'round', 'line-cap': 'round' },
              paint: {
                'line-color': lineColor(inst.label),
                'line-width': 3,
                'line-opacity': 0.6,
                'line-dasharray': [2, 1], // dashed to distinguish from live tracks
              },
            });
            historyLayerIds.current.push(sourceId);
          }
        });
      });
    };

    const loadHistory = async () => {
      try {
        const params = new URLSearchParams();
        if (timeFilter !== 'all') params.set('period', timeFilter);
        if (typeFilter !== 'all') params.set('type', typeFilter);
        const res = await fetch(`/api/sights?${params.toString()}`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const { sights } = await res.json();
        if (cancelled) return;
        clearHistory();
        renderHistory(sights || []);
      } catch (e) {
        console.error('Failed to load historical sightings:', e);
      }
    };

    loadHistory();
    return () => {
      cancelled = true;
    };
  }, [mapReady, timeFilter, typeFilter]);

  const handleFileUpload = (e) => {
    const file = e.target.files[0];
    if (file) {
      const url = URL.createObjectURL(file);
      hiddenVideoRef.current.srcObject = null;
      hiddenVideoRef.current.src = url;
      setIsLiveCameraActive(false);
    }
  };

  const startLiveCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' }
      });
      hiddenVideoRef.current.src = ""; // Clear file url if any
      hiddenVideoRef.current.srcObject = stream;
      hiddenVideoRef.current.play();
      setIsLiveCameraActive(true);

      // Automatically start analyzing the live stream
      setTimeout(handleAnalyze, 500);
    } catch (err) {
      console.error("Error accessing camera:", err);
      alert("Could not access camera. Ensure you are on HTTPS and have granted permissions.");
    }
  };

  const stopLiveCamera = () => {
    if (hiddenVideoRef.current.srcObject) {
      const stream = hiddenVideoRef.current.srcObject;
      const tracks = stream.getTracks();
      tracks.forEach(track => track.stop());
      hiddenVideoRef.current.srcObject = null;
    }
    // Close the peer connection AND signaling socket so the Sight is finalized
    endCurrentSession();
    if (displayVideoRef.current) {
      displayVideoRef.current.srcObject = null;
    }
    setIsLiveCameraActive(false);
  };

  const enableRealSensors = async () => {
    // Note: Geolocation and DeviceOrientation generally require HTTPS or localhost.
    // If you are connecting from a phone via IP address (e.g. 192.168.x.x),
    // you might need to enable a flag like chrome://flags/#unsafely-treat-insecure-origin-as-secure
    // or use a secure tunnel (ngrok) for this to work perfectly.

    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      try {
        const permissionState = await DeviceOrientationEvent.requestPermission();
        if (permissionState !== 'granted') {
          alert('Permission to access device orientation was denied');
          return;
        }
      } catch (error) {
        console.error(error);
        alert('Error requesting orientation permission. Ensure you are on HTTPS or localhost.');
      }
    }

    window.addEventListener('deviceorientation', (event) => {
      // Use webkitCompassHeading if available (iOS true north), fallback to alpha
      if (event.webkitCompassHeading !== undefined && event.webkitCompassHeading !== null) {
        sensorDataRef.current.heading = event.webkitCompassHeading;
      } else if (event.alpha !== null) {
        // Fallback for non-iOS devices
        // Note: event.alpha is sometimes inverted or offset, but we use it as a fallback
        sensorDataRef.current.heading = 360 - event.alpha;
      }
      if (event.beta !== null) sensorDataRef.current.pitch = event.beta;
      if (event.gamma !== null) sensorDataRef.current.roll = event.gamma;
    });

    if ('geolocation' in navigator) {
      navigator.geolocation.watchPosition((position) => {
        sensorDataRef.current.lat = position.coords.latitude;
        sensorDataRef.current.lon = position.coords.longitude;
        if (position.coords.altitude !== null) {
          sensorDataRef.current.alt = position.coords.altitude;
        }

        // Also update map center when real GPS comes in so you see where you are
        if (map.current) {
            map.current.setCenter([position.coords.longitude, position.coords.latitude]);
        }

        // Live update the user's green dot on the map
        if (userMarkerRef.current) {
            userMarkerRef.current.setLngLat([position.coords.longitude, position.coords.latitude]);
        }
      }, (error) => {
        console.warn('GPS error:', error.message);
        alert('GPS Error: ' + error.message);
      }, {
        enableHighAccuracy: true,
        maximumAge: 0
      });
      setUseRealSensors(true);
    } else {
      alert("Geolocation is not supported by this browser.");
    }
  };

  const handleAnalyze = async () => {
    if (!hiddenVideoRef.current.src && !hiddenVideoRef.current.srcObject) {
      alert("Please upload a video or start the live camera first!");
      return;
    }

    // End any previous session first so the prior Sight is finalized and this
    // analyze starts a brand-new, cleanly separated Sight.
    endCurrentSession();

    // Start playing hidden video
    hiddenVideoRef.current.play();

    // 1. Capture stream from hidden video
    let stream;
    if (hiddenVideoRef.current.srcObject) {
      stream = hiddenVideoRef.current.srcObject;
    } else if (hiddenVideoRef.current.captureStream) {
      stream = hiddenVideoRef.current.captureStream();
    } else if (hiddenVideoRef.current.mozCaptureStream) {
      stream = hiddenVideoRef.current.mozCaptureStream();
    } else {
      // Create a canvas to extract the video frames if captureStream is missing (Safari)
      const canvas = document.createElement('canvas');
      // Set canvas size based on video dimensions once it's loaded
      canvas.width = hiddenVideoRef.current.videoWidth || 640;
      canvas.height = hiddenVideoRef.current.videoHeight || 480;
      const ctx = canvas.getContext('2d');

      const drawFrame = () => {
        if (!hiddenVideoRef.current.paused && !hiddenVideoRef.current.ended) {
          ctx.drawImage(hiddenVideoRef.current, 0, 0, canvas.width, canvas.height);
          requestAnimationFrame(drawFrame);
        }
      };

      hiddenVideoRef.current.addEventListener('play', () => {
        drawFrame();
      });

      // Capture at 30 FPS
      stream = canvas.captureStream(30);
    }

    // Each press of "Analyze" starts a brand-new recording = a new "Sight".
    // crypto.randomUUID() produces a v4 UUID; collisions are astronomically
    // unlikely, and the `uuid` column is UNIQUE in the DB, so the backend's
    // get-or-create acts as the final guarantee that it doesn't already exist.
    const sightUuid = crypto.randomUUID();
    console.log(`Starting new Sight: ${sightUuid}`);

    // 2. Setup WebRTC
    const pc = new RTCPeerConnection();
    pcRef.current = pc;

    // Add tracks to PC
    stream.getTracks().forEach(track => pc.addTrack(track, stream));

    // 3. Receive annotated video from backend
    pc.ontrack = (event) => {
      if (displayVideoRef.current && event.streams && event.streams[0]) {
        displayVideoRef.current.srcObject = event.streams[0];
        displayVideoRef.current.play();
      }
    };

    // 4. Data channel for metadata
    const channel = pc.createDataChannel("metadata");
    channel.onopen = () => {
      console.log("Data channel open");
      // Session-level identity the backend needs to create the Sight row.
      const sessionMeta = { user_id: user?.id, sight_uuid: sightUuid };
      // Send simulated or real sensor data, tagged with the session identity
      const interval = setInterval(() => {
        if (channel.readyState === "open") {
          channel.send(JSON.stringify({ ...sensorDataRef.current, ...sessionMeta }));
        } else {
          clearInterval(interval);
        }
      }, 33);

      // Stop interval on close
      channel.onclose = () => clearInterval(interval);
    };

    // 5. Signaling
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const signalingWsUrl = `${protocol}//${window.location.host}/ws/signaling`;
    const signalingWs = new WebSocket(signalingWsUrl);
    signalingWsRef.current = signalingWs;
    signalingWs.onopen = async () => {
      console.log('Connected to signaling server');
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      signalingWs.send(JSON.stringify({
        type: pc.localDescription.type,
        sdp: pc.localDescription.sdp
      }));
    };

    signalingWs.onmessage = async (event) => {
      const data = JSON.parse(event.data);
      if (data.type === "answer") {
        await pc.setRemoteDescription(new RTCSessionDescription(data));
      } else if (data.type === "candidate") {
        await pc.addIceCandidate(new RTCIceCandidate(data.candidate));
      }
    };

    pc.onicecandidate = (event) => {
      if (event.candidate && signalingWs.readyState === WebSocket.OPEN) {
        signalingWs.send(JSON.stringify({
          type: 'candidate',
          candidate: event.candidate
        }));
      }
    };
  };

  const operatorName = user?.name || user?.username || user?.phoneNumber || 'OPERATOR';

  return (
    <div style={{ width: '100vw', height: '100vh', display: 'flex', margin: 0, padding: 0 }}>
      {/* Map Container */}
      <div ref={mapContainer} style={{ flex: 1 }} />

      {/* Sidebar for Video and Raw Data */}
      <div style={{ width: isVideoExpanded ? '50vw' : '400px', transition: 'width 0.3s ease-in-out', backgroundColor: '#f0f0f0', borderLeft: '1px solid #ccc', display: 'flex', flexDirection: 'column' }}>

        {/* Operator Header Bar */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 20px', backgroundColor: '#0A0C0F', color: '#E6E9EC', borderBottom: '1px solid rgba(255,255,255,0.1)', flexShrink: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
            <div style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#39D98A', boxShadow: '0 0 8px #39D98A', flexShrink: 0 }} />
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: '9px', letterSpacing: '0.18em', color: '#6B7079', fontFamily: 'ui-monospace, Menlo, monospace' }}>SILVERNORTH // OPERATOR</div>
              <div style={{ fontSize: '14px', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{operatorName}</div>
            </div>
          </div>
          <button
            onClick={onSignOut}
            style={{ padding: '6px 12px', backgroundColor: 'transparent', color: '#9aa0a6', border: '1px solid rgba(255,255,255,0.18)', borderRadius: '4px', cursor: 'pointer', fontSize: '11px', letterSpacing: '0.12em', textTransform: 'uppercase', flexShrink: 0 }}
          >
            Sign Out
          </button>
        </div>

        {/* Top Section: Video Upload & Analysis (Fixed Height) */}
        <div style={{ padding: '20px', paddingBottom: '10px', flexShrink: 0 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
            <h2 style={{ margin: 0 }}>Video Analysis</h2>
            <button
              onClick={() => setIsVideoExpanded(!isVideoExpanded)}
              style={{ padding: '5px 10px', backgroundColor: '#333', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer' }}
            >
              {isVideoExpanded ? 'Collapse Video' : 'Expand Video'}
            </button>
          </div>
          <div style={{ marginBottom: '20px', background: 'white', padding: '15px', borderRadius: '8px', boxShadow: '0 2px 4px rgba(0,0,0,0.1)' }}>
            <input
              type="file"
              accept="video/*"
              ref={fileInputRef}
              onChange={handleFileUpload}
              style={{ marginBottom: '10px', width: '100%', display: isLiveCameraActive ? 'none' : 'block' }}
            />
            {!isLiveCameraActive && (
              <div style={{ textAlign: 'center', margin: '10px 0', color: '#666', fontSize: '14px', fontWeight: 'bold' }}>OR</div>
            )}
            <button
              onClick={isLiveCameraActive ? stopLiveCamera : startLiveCamera}
              style={{ width: '100%', marginBottom: '10px', padding: '10px', backgroundColor: isLiveCameraActive ? '#dc3545' : '#17a2b8', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold' }}
            >
              {isLiveCameraActive ? 'Stop Live Camera' : 'Use Live Camera'}
            </button>
            <button
              onClick={handleAnalyze}
              style={{ width: '100%', padding: '10px', backgroundColor: '#007bff', color: 'white', border: 'none', borderRadius: '4px', cursor: 'pointer', fontWeight: 'bold' }}
            >
              Analyze Video
            </button>
            <button
              onClick={enableRealSensors}
              disabled={useRealSensors}
              style={{ width: '100%', marginTop: '10px', padding: '10px', backgroundColor: useRealSensors ? '#28a745' : '#6c757d', color: 'white', border: 'none', borderRadius: '4px', cursor: useRealSensors ? 'default' : 'pointer', fontWeight: 'bold' }}
            >
              {useRealSensors ? 'Real Sensors Active ✓' : 'Use Real Phone Sensors'}
            </button>
          </div>

          {/* Hidden video element used to capture stream */}
          <video ref={hiddenVideoRef} style={{ display: 'none' }} muted loop playsInline />

          {/* Display video element for annotated stream (Fixed Aspect Ratio) */}
          <div style={{ background: 'black', borderRadius: '8px', overflow: 'hidden', aspectRatio: '16/9', display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative' }}>
            <video
              ref={displayVideoRef}
              style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
              muted
              autoPlay
              playsInline
            />
            {!displayVideoRef.current?.srcObject && <span style={{ color: 'white', position: 'absolute' }}>Annotated Video Stream</span>}
          </div>
        </div>

        {/* Historical Sightings Filters */}
        <div style={{ padding: '0 20px 10px', flexShrink: 0 }}>
          <div style={{ background: 'white', padding: '15px', borderRadius: '8px', boxShadow: '0 2px 4px rgba(0,0,0,0.1)' }}>
            <h3 style={{ margin: '0 0 10px', fontSize: '15px' }}>Past Sightings</h3>
            <div style={{ display: 'flex', gap: '10px' }}>
              <label style={{ flex: 1, fontSize: '12px', color: '#555' }}>
                Time
                <select
                  value={timeFilter}
                  onChange={(e) => setTimeFilter(e.target.value)}
                  style={{ width: '100%', marginTop: '4px', padding: '6px', borderRadius: '4px', border: '1px solid #ccc' }}
                >
                  <option value="day">Past Day</option>
                  <option value="week">Past Week</option>
                  <option value="month">Past Month</option>
                  <option value="all">All Time</option>
                </select>
              </label>
              <label style={{ flex: 1, fontSize: '12px', color: '#555' }}>
                Type
                <select
                  value={typeFilter}
                  onChange={(e) => setTypeFilter(e.target.value)}
                  style={{ width: '100%', marginTop: '4px', padding: '6px', borderRadius: '4px', border: '1px solid #ccc' }}
                >
                  <option value="all">All Types</option>
                  <option value="bird">Bird</option>
                  <option value="drone">Drone</option>
                  <option value="animal">Animal</option>
                </select>
              </label>
            </div>
          </div>
        </div>

        {/* Bottom Section: Live Targets (Scrollable) */}
        <div style={{ flexGrow: 1, padding: '20px', paddingTop: '10px', overflowY: 'auto', display: 'flex', flexDirection: 'column' }}>
          <h2 style={{ marginTop: 0 }}>Live Targets</h2>
          {Object.values(targets).length === 0 && (
            <p style={{ color: '#666' }}>Waiting for detections...</p>
          )}
          {Object.values(targets).map(t => (
            <div key={t.id} style={{ marginBottom: '15px', padding: '10px', background: 'white', borderRadius: '8px', boxShadow: '0 2px 4px rgba(0,0,0,0.1)' }}>
              <strong style={{ display: 'block', borderBottom: '1px solid #eee', paddingBottom: '5px', marginBottom: '5px' }}>
                {t.label} - {t.id}
              </strong>
              <div style={{ fontSize: '14px', fontFamily: 'monospace' }}>
                Lat: {t.lat.toFixed(6)}<br/>
                Lon: {t.lon.toFixed(6)}<br/>
                Alt: {t.alt.toFixed(1)}m
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default MapView;
