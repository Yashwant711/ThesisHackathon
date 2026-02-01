import React, { useState, useEffect } from 'react';
import './App.css';
import { db, fs } from './firebase';
import { ref, onValue } from "firebase/database";
import { collection, query, where, getDocs, addDoc } from "firebase/firestore";

// utils.js or outside component
function getDistanceFromLatLonInKm(lat1, lon1, lat2, lon2) {
  const R = 6371; // Radius of the earth in km
  const dLat = deg2rad(lat2 - lat1);
  const dLon = deg2rad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(deg2rad(lat1)) * Math.cos(deg2rad(lat1)) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c; // Distance in km
}

function deg2rad(deg) {
  return deg * (Math.PI / 180);
}

const App = () => {
  const [showDrivers, setShowDrivers] = useState(false);
  const [expandedDriverId, setExpandedDriverId] = useState(null);
  const [drivers, setDrivers] = useState([]);
  const [locationQuery, setLocationQuery] = useState("");
  const [isSorting, setIsSorting] = useState(false);


  useEffect(() => {
    const driverRef = ref(db, 'drivers');

    const unsubscribe = onValue(driverRef, (snapshot) => {
      const data = snapshot.val();

      if (data) {
        // FIX: Destructure [id, driverData] from Object.entries
      const driversArray = Object.entries(data)
        .map(([id, driverData]) => ({
          id,             
          ...driverData   
        }))
        .filter(driver => driver.available === true); // Only keep drivers where available is true

      setDrivers(driversArray);
      } else {
        setDrivers([]);
      }

    });


    return () => unsubscribe();
  }, []); // Keep dependency array empty to avoid re-subscribing on every toggle

  // Helper: Check Firestore cache
  const getCoordsFromFirebase = async (address) => {
    const q = query(
      collection(fs, "location_cache"), 
      where("address", "==", address.toLowerCase()) // Normalize to lowercase
    );

    const querySnapshot = await getDocs(q);
    
    if (!querySnapshot.empty) {
      // Found it in cache! Return the first result
      return querySnapshot.docs[0].data(); 
    }
    return null;
  };

  // Helper: Save to Firestore cache
  const saveCoordsToFirebase = async (address, lat, lon) => {
    try {
      await addDoc(collection(fs, "location_cache"), {
        address: address.toLowerCase(), // Save as lowercase
        lat: parseFloat(lat),
        lon: parseFloat(lon),
        timestamp: new Date()
      });
      console.log(`Cached ${address} to Firestore`);
    } catch (e) {
      console.error("Error adding document: ", e);
    }
  };

  // THE MAIN FUNCTION
  const getCoordinates = async (address) => {
    if (!address) return null;
    const cleanAddress = address.trim();
    const queryWithContext = `${cleanAddress}, IIT Kanpur, Kanpur, UP, India`;
    const API_KEY = import.meta.env.VITE_LOCATIONIQ_KEY;

    // 1. Check Firebase First
    const cachedData = await getCoordsFromFirebase(cleanAddress);
    if (cachedData) {
      return { lat: cachedData.lat, lon: cachedData.lon };
    }

    // 2. If not in DB, call API (LocationIQ)
    console.log(`Fetching ${cleanAddress} from API...`);
    try {
      const response = await fetch(
        `https://us1.locationiq.com/v1/search.php?key=${API_KEY}&q=${encodeURIComponent(queryWithContext)}&format=json`
      );
      const data = await response.json();

      if (data && data.length > 0) {
        const lat = data[0].lat;
        const lon = data[0].lon;

        // 3. Save to Firebase for next time
        // We don't await this, so the UI doesn't lag waiting for the save
        saveCoordsToFirebase(cleanAddress, lat, lon);

        return { lat: parseFloat(lat), lon: parseFloat(lon) };
      }
    } catch (err) {
      console.error("API Error", err);
    }
    return null;
  };





























  const handleSort = async () => {
    if (isSorting) return;
    if (!locationQuery) {
      alert("Please enter your location first");
      return;
    }

    setIsSorting(true);

    try {
      // 1. Get User Coordinates
      const userCoords = await getCoordinates(locationQuery);
      if (!userCoords) throw new Error("User location not found");

      // 2. Get Driver Coordinates (Parallel)
      const driversWithDistances = await Promise.all(
        drivers.map(async (driver) => {
          // If driver already has lat/lon in the object, skip fetch
          let { lat, lon } = driver;

          if (!lat || !lon) {
            const coords = await getCoordinates(driver.location);
            if (coords) {
              lat = coords.lat;
              lon = coords.lon;
            }
          }

          // Calculate Distance
          let distance = Infinity;
          if (lat && lon) {
            distance = getDistanceFromLatLonInKm(userCoords.lat, userCoords.lon, lat, lon);
          }

          return { ...driver, distance, lat, lon };
        })
      );

      // 3. Sort
      const sortedDrivers = driversWithDistances.sort((a, b) => a.distance - b.distance);

      // 4. Update UI
      setDrivers(sortedDrivers);

    } catch (error) {
      console.error(error);
    } finally {
      setIsSorting(false);
    }
  };

  const handleToggleDrivers = () => {
    // In the future, fetch from Firebase here
    setShowDrivers(!showDrivers);
  };

  const toggleDriverDetails = (id) => {
    setExpandedDriverId(expandedDriverId === id ? null : id);
  };

  return (
    <div className="app-container">
      {/* Header / Admin Placeholder */}
      <header className="app-header">
        <h1>IITK Auto Service</h1>
        <button className="admin-link" onClick={() => alert("Admin Panel: To be implemented")}>
          Admin Login
        </button>
      </header>

      <main className="main-content">
        {/* User Section */}
        <section className="user-section">
          <div className="hero-action">
            <button 
              className={`find-ride-btn ${showDrivers ? 'active' : ''}`}
              onClick={handleToggleDrivers}
            >
              {showDrivers ? 'Close List' : 'Looking for a Ride?'}
            </button>
          </div>

          {showDrivers && (
            <div className="driver-section">
              {/* --- NEW SEARCH BAR --- */}
              <div className="search-container">
                <input
                  type="text"
                  className="location-search-input"
                  placeholder="Enter your location..."
                  value={locationQuery}
                  onChange={(e) => {
                    setLocationQuery(e.target.value);
                  }}
                />

                <button className="sort-button" onClick={handleSort} disabled={isSorting}
                style={{ opacity: isSorting ? 0.7 : 1 }}>
                    {/* SVG Icon for Sort */}
                    <svg 
                      xmlns="http://www.w3.org/2000/svg" 
                      width="20" 
                      height="20" 
                      viewBox="0 0 24 24" 
                      fill="none" 
                      stroke="currentColor" 
                      strokeWidth="2" 
                      strokeLinecap="round" 
                      strokeLinejoin="round"
                    >
                      <line x1="21" y1="10" x2="3" y2="10"></line>
                      <line x1="21" y1="6" x2="3" y2="6"></line>
                      <line x1="21" y1="14" x2="3" y2="14"></line>
                      <line x1="21" y1="18" x2="3" y2="18"></line>
                    </svg>
                    <span>Sort</span>
                  </button>

              </div>

              <div className="driver-list">
                {/* Filter logic: 
                  If query is empty, show all. 
                  If query exists, check if driver.location includes the text.
                */}
                {drivers
                  .map((driver) => (
                    <div 
                      key={driver.id} 
                      className="driver-card" 
                      onClick={() => toggleDriverDetails(driver.id)}
                    >
                      <div className="driver-summary">
                        <span className="driver-name">{driver.name}</span>
                        
                        <div className="driver-meta">
                          <span className="driver-type badge">{driver.vehicleType}</span>
                          <span className="driver-loc">
                            {/* Highlight the match if you want, strictly optional */}
                            📍 {driver.location && driver.location !== "None" ? driver.location : "No Location"}
                          </span>
                        </div>
                      </div>
                      
                      {expandedDriverId === driver.id && (
                        <div className="driver-details">
                          <p className="phone-display">{driver.phone}</p>
                          <a href={`tel:${driver.phone}`} className="call-btn">
                            Call Now
                          </a>
                        </div>
                      )}
                    </div>
                  ))}
                
                {/* Optional: Show message if no drivers match */}
                {drivers.filter(d => d.location?.toLowerCase().includes(locationQuery.toLowerCase())).length === 0 && (
                  <p style={{ textAlign: "center", color: "#666" }}>No drivers found in this location.</p>
                )}
              </div>
            </div>
          )}
        </section>

      <aside className="driver-instructions">
        <div className="instruction-card">
          <h2>Drive on Your Terms</h2>
          <span className="tagline">Turn empty seats into cash with a simple text.</span>

          <div className="sms-number-box" style={{ textAlign: 'center' }}>
            <p>
              To join or update your status, send an SMS to:
              <br />
              <strong>+91 62644 42256</strong>
            </p>
          </div>

          <div className="command-container">
            {/* Registration */}
            <div className="command-item">
              <p className="instruction-text">To register as a new driver:</p>
              {/* Added href with body=START and a trailing space */}
              <a 
                href="sms:+916264442256?body=START " 
                className="sms-bubble"
                style={{ textDecoration: 'none', color: 'inherit', cursor: 'pointer', display: 'block' }}
              >
                <code>START vehicle_name full_name</code>
              </a>
              <small className="example-text">Ex: START Auto Rajesh Kumar Singh</small>
            </div>

            {/* Available */}
            <div className="command-item">
              <p className="instruction-text">To mark yourself as Available or To update your Location:</p>
              {/* Added href with body=AVL and a trailing space */}
              <a 
                href="sms:+916264442256?body=AVL " 
                className="sms-bubble"
                style={{ textDecoration: 'none', color: 'inherit', cursor: 'pointer', display: 'block' }}
              >
                <code>AVL location_name</code>
              </a>
              <small className="example-text">Ex: AVL Hall 14</small>
            </div>

            {/* Not Available */}
            <div className="command-item">
              <p className="instruction-text">To go offline (Not Available):</p>
              {/* No trailing space needed for NAVL as per your example */}
              <a 
                href="sms:+916264442256?body=NAVL" 
                className="sms-bubble"
                style={{ textDecoration: 'none', color: 'inherit', cursor: 'pointer', display: 'block' }}
              >
                <code>NAVL</code>
              </a>
              <small className="example-text">Ex: NAVL</small>
            </div>
          </div>
        </div>
      </aside>

      </main>
    </div>
  );
};

export default App;