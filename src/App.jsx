import { useEffect, useRef, useState } from 'react';
import mapboxgl from 'mapbox-gl';
import 'mapbox-gl/dist/mapbox-gl.css';

// TODO: Replace with your actual Mapbox access token
mapboxgl.accessToken = '';

function App() {
  const mapContainer = useRef(null);
  const map = useRef(null);
  const markers = useRef({}); // Store marker instances by ID
  const [targets, setTargets] = useState({});

  useEffect(() => {
    // 1. Initialize Mapbox (Centered on NYC to match your mock data)
    if (map.current) return;
    map.current = new mapboxgl.Map({
      container: mapContainer.current,
      style: 'mapbox://styles/mapbox/satellite-streets-v12',
      center: [-74.0060, 40.7128], // Longitude, Latitude
      zoom: 16,
      pitch: 45,
    });

    // 2. Connect to Python WebSocket
    const ws = new WebSocket('ws://localhost:3004/ws/locations');

    ws.onopen = () => console.log('Connected to Tracking Server');
    
    ws.onmessage = (event) => {
      const data = JSON.parse(event.data);
      
      // Update React state (to show a list in the sidebar)
      setTargets(prev => ({ ...prev, [data.id]: data }));

      // 3. Update or Create Mapbox Marker
      if (markers.current[data.id]) {
        // Move existing marker
        markers.current[data.id].setLngLat([data.lon, data.lat]);
      } else {
        // Create new marker
        const el = document.createElement('div');
        el.className = 'custom-marker';
        el.style.backgroundColor = data.label === 'Drone' ? 'red' : 'blue';
        el.style.width = '20px';
        el.style.height = '20px';
        el.style.borderRadius = '50%';
        el.style.border = '2px solid white';
        el.style.boxShadow = '0 0 10px rgba(0,0,0,0.5)';

        const newMarker = new mapboxgl.Marker(el)
          .setLngLat([data.lon, data.lat])
          .setPopup(new mapboxgl.Popup({ offset: 25 }).setText(`${data.label} - ${data.id} (Alt: ${data.alt.toFixed(1)}m)`))
          .addTo(map.current);
          
        markers.current[data.id] = newMarker;
      }
    };

    // 4. Add a red dot at the center of the map
    const centerEl = document.createElement('div');
    centerEl.className = 'center-marker';
    centerEl.style.backgroundColor = 'red';
    centerEl.style.width = '15px';
    centerEl.style.height = '15px';
    centerEl.style.borderRadius = '50%';
    centerEl.style.border = '2px solid white';
    centerEl.style.boxShadow = '0 0 10px rgba(0,0,0,0.5)';

    // Add it to the initial center
    const centerMarker = new mapboxgl.Marker(centerEl)
      .setLngLat(map.current.getCenter())
      .addTo(map.current);

    // Update the marker position whenever the map moves
    map.current.on('move', () => {
      centerMarker.setLngLat(map.current.getCenter());
    });

    // Cleanup ONLY when the component actually unmounts for good
    return () => {
      if (ws.readyState === 1) { // 1 is OPEN
        ws.close();
      }
      centerMarker.remove();
    };
  }, []);

  return (
    <div style={{ width: '100vw', height: '100vh', display: 'flex', margin: 0, padding: 0 }}>
      {/* Map Container */}
      <div ref={mapContainer} style={{ flex: 1 }} />
      
      {/* Sidebar for raw data */}
      <div style={{ width: '300px', padding: '20px', backgroundColor: '#f0f0f0', overflowY: 'auto', borderLeft: '1px solid #ccc' }}>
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
  );
}

export default App;