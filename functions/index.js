const functions = require("firebase-functions");
const admin = require("firebase-admin");
admin.initializeApp();

exports.receiveSMS = functions.https.onRequest(async (req, res) => {
  const {event, payload} = req.body;

  if (event !== "sms:received") return res.status(200).send("Ignored event");

  const rawText = payload.message.trim().toUpperCase();
  const phone = payload.phoneNumber;
  const parts = rawText.split(/\s+/);
  const command = parts[0];

  // Reference to the driver path in RTDB
  const driverRef = admin.database().ref(`drivers/${phone}`);

  try {
    // --- 1. REGISTRATION: START <VEHICLE>, <NAME> ---
    if (command === "START") {
      // Split by whitespace: [START, vehicle, namePart1, namePart2...]
      const parts = rawText.trim().split(/\s+/);
      // Extract vehicle (the word immediately after START)
      const vehicle = parts[1] || "Auto";
      // Join everything else back together as the Full Name
      const name = parts.slice(2).join(" ") || "Unknown";
      // 1. Fetch existing data to check if user is new
      const snapshot = await driverRef.get();
      const existingData = snapshot.val();
      // 2. Prepare update object
      const updatePayload = {
        name: name,
        vehicleType: vehicle,
        phone: phone,
        lastUpdated: admin.database.ServerValue.TIMESTAMP,
      };

      // 3. Only set 'available: false' if the user doesn't exist yet
      // If they do exist, we don't include 'available' in the update,
      // so the database keeps the old value.
      if (!existingData) {
        updatePayload.available = false;
        updatePayload.location = "None";
      }

      await driverRef.update(updatePayload);

      return res.status(200).send(
        existingData ? "Details Updated" : "Driver Registered",
      );
    }

    // Check if driver exists for subsequent commands
    const snapshot = await driverRef.get();
    if (!snapshot.exists()) {
      return res.status(200).send(
          "Unregistered Driver - Ignored",
      );
    }

    // --- 2. SET AVAILABLE: AVL <LOCATION> ---
    if (command === "AVL") {
      const location = parts.slice(1).join(" ") || "Unknown Location";
      await driverRef.update({
        available: true,
        location: location,
        lastUpdated: admin.database.ServerValue.TIMESTAMP,
      });
      return res.status(200).send("Status: Available");
    }

    // --- 3. SET NOT AVAILABLE: NAVL ---
    if (command === "NAVL") {
      await driverRef.update({
        available: false,
        lastUpdated: admin.database.ServerValue.TIMESTAMP,
      });
      return res.status(200).send("Status: Not Available");
    }

    return res.status(200).send("Not a valid command");
  } catch (error) {
    console.error("Processing Error:", error);
    return res.status(500).send("Internal Server Error");
  }
});
