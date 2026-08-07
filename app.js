// Quick-Quote Dispatcher - Application Logic

// Constants
const POSTCODE_REGEX = /^[A-Z]{1,2}[0-9R][0-9A-Z]?\s?[0-9][A-Z]{2}$/i;
const KM_TO_MILES_FACTOR = 0.621371;
const ROAD_BUFFER_MULTIPLIER = 1.22;
const IMPERIAL_GALLON_TO_LITRES = 4.54609;
const DEFRA_DIESEL_CO2_FACTOR = 2.512;

// Elements
const originInput = document.getElementById('originPostcode');
const destInput = document.getElementById('destinationPostcode');
const dieselPriceInput = document.getElementById('dieselPrice');
const truckMpgInput = document.getElementById('truckMpg');
const statusBar = document.getElementById('statusBar');

const milesResult = document.getElementById('milesResult');
const costResult = document.getElementById('costResult');
const co2Result = document.getElementById('co2Result');

// State Management
let state = {
  dieselPrice: 1.45,
  truckMpg: 8.0,
  originCoords: null,
  destCoords: null,
  activeController: null
};

// Initialize Application
function init() {
  loadDefaults();
  setupEventListeners();
  originInput.focus();
}

// Load daily defaults from localStorage or use fallback values
function loadDefaults() {
  const savedPrice = localStorage.getItem('qq_dieselPrice');
  const savedMpg = localStorage.getItem('qq_truckMpg');

  if (savedPrice) {
    state.dieselPrice = parseFloat(savedPrice);
  }
  if (savedMpg) {
    state.truckMpg = parseFloat(savedMpg);
  }

  dieselPriceInput.value = state.dieselPrice.toFixed(2);
  truckMpgInput.value = state.truckMpg.toFixed(1);
}

// Save defaults to localStorage
function saveDefaults() {
  state.dieselPrice = parseFloat(dieselPriceInput.value) || 1.45;
  state.truckMpg = parseFloat(truckMpgInput.value) || 8.0;

  localStorage.setItem('qq_dieselPrice', state.dieselPrice.toString());
  localStorage.setItem('qq_truckMpg', state.truckMpg.toString());

  // If result is already showing, re-run calculation with new defaults
  if (state.originCoords && state.destCoords) {
    calculateAndDisplayMetrics();
  }
}

// Reset the entire UI state
function resetWorkflow() {
  // Cancel any active network requests
  if (state.activeController) {
    state.activeController.abort();
    state.activeController = null;
  }

  originInput.value = '';
  destInput.value = '';
  state.originCoords = null;
  state.destCoords = null;

  milesResult.textContent = '---';
  costResult.textContent = '---';
  co2Result.textContent = '---';

  statusBar.textContent = 'Ready for input. Enter or Esc clears.';
  statusBar.className = 'text-sm font-semibold tracking-wide text-zinc-500 select-none';

  originInput.focus();
}

// Validate individual postcode formats
function isValidPostcode(postcode) {
  return POSTCODE_REGEX.test(postcode.trim());
}

// Trigger loading indicators on metric cards
function showLoadingState() {
  const dotsHtml = '<span class="loading-dot">.</span><span class="loading-dot">.</span><span class="loading-dot">.</span>';
  milesResult.innerHTML = dotsHtml;
  costResult.innerHTML = dotsHtml;
  co2Result.innerHTML = dotsHtml;

  statusBar.textContent = 'Postcodes.io API... Querying Coordinates...';
  statusBar.className = 'text-sm font-semibold tracking-wide text-amber-500 animate-pulse select-none';
}

// Haversine Formula for distance calculation (As the crow flies)
function haversineDistance(lat1, lon1, lat2, lon2) {
  const R = 6371; // Earth's radius in kilometers
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  
  const a = 
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * 
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c; // Distance in kilometers
}

// Calculate the metrics based on coords and current defaults
function calculateAndDisplayMetrics() {
  if (!state.originCoords || !state.destCoords) return;

  const { lat: lat1, lon: lon1 } = state.originCoords;
  const { lat: lat2, lon: lon2 } = state.destCoords;

  // 1. Distance in km
  const distanceKm = haversineDistance(lat1, lon1, lat2, lon2);

  // 2. Convert to miles
  const milesRaw = distanceKm * KM_TO_MILES_FACTOR;

  // 3. Apply 22% road buffer
  const bufferedMiles = milesRaw * ROAD_BUFFER_MULTIPLIER;

  // 4. Calculate litres used: (Buffered Miles / MPG) * 4.54609
  const litresUsed = (bufferedMiles / state.truckMpg) * IMPERIAL_GALLON_TO_LITRES;

  // 5. Estimated cost: Litres Used * Diesel Price
  const estimatedCost = litresUsed * state.dieselPrice;

  // 6. Estimated CO2: Litres Used * DEFRA diesel factor
  const estimatedCo2 = litresUsed * DEFRA_DIESEL_CO2_FACTOR;

  // Update DOM
  milesResult.textContent = bufferedMiles.toFixed(1);
  costResult.textContent = '£' + estimatedCost.toFixed(2);
  co2Result.textContent = estimatedCo2.toFixed(1);

  statusBar.textContent = 'Calculation complete.';
  statusBar.className = 'text-sm font-semibold tracking-wide text-emerald-500 select-none';
}

// Fetch coordinates from postcodes.io
async function fetchCoordinates() {
  const originVal = originInput.value.trim();
  const destVal = destInput.value.trim();

  if (!isValidPostcode(originVal) || !isValidPostcode(destVal)) {
    return;
  }

  // Cancel any running requests
  if (state.activeController) {
    state.activeController.abort();
  }

  state.activeController = new AbortController();
  const signal = state.activeController.signal;

  showLoadingState();

  try {
    const originUrl = `https://api.postcodes.io/postcodes/${encodeURIComponent(originVal)}`;
    const destUrl = `https://api.postcodes.io/postcodes/${encodeURIComponent(destVal)}`;

    const [originRes, destRes] = await Promise.all([
      fetch(originUrl, { signal }),
      fetch(destUrl, { signal })
    ]);

    const originData = await originRes.json();
    const destData = await destRes.json();

    if (originData.status !== 200) {
      throw new Error(`Origin Postcode "${originVal}" not found.`);
    }

    if (destData.status !== 200) {
      throw new Error(`Destination Postcode "${destVal}" not found.`);
    }

    state.originCoords = {
      lat: originData.result.latitude,
      lon: originData.result.longitude
    };

    state.destCoords = {
      lat: destData.result.latitude,
      lon: destData.result.longitude
    };

    calculateAndDisplayMetrics();

  } catch (error) {
    if (error.name === 'AbortError') return;

    // Reset result fields on failure
    milesResult.textContent = '---';
    costResult.textContent = '---';
    co2Result.textContent = '---';

    statusBar.textContent = error.message || 'Error communicating with Postcodes.io';
    statusBar.className = 'text-sm font-semibold tracking-wide text-red-500 select-none';
  } finally {
    state.activeController = null;
  }
}

// Set up Event Listeners
function setupEventListeners() {
  // Listen for changes in inputs to trigger calculations
  const checkInputsAndRun = () => {
    const originVal = originInput.value.trim();
    const destVal = destInput.value.trim();

    if (isValidPostcode(originVal) && isValidPostcode(destVal)) {
      fetchCoordinates();
    } else {
      // Clear output if user backspaces to invalid postcodes
      milesResult.textContent = '---';
      costResult.textContent = '---';
      co2Result.textContent = '---';
      statusBar.textContent = 'Ready for input. Enter or Esc clears.';
      statusBar.className = 'text-sm font-semibold tracking-wide text-zinc-500 select-none';
    }
  };

  originInput.addEventListener('input', checkInputsAndRun);
  destInput.addEventListener('input', checkInputsAndRun);

  // Daily defaults change listeners
  dieselPriceInput.addEventListener('change', saveDefaults);
  truckMpgInput.addEventListener('change', saveDefaults);
  dieselPriceInput.addEventListener('input', saveDefaults);
  truckMpgInput.addEventListener('input', saveDefaults);

  // Keyboard Navigation & Shortcuts
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' || e.key === 'Enter') {
      // Check if target is one of the postcode fields
      if (document.activeElement === originInput || document.activeElement === destInput) {
        e.preventDefault();
        resetWorkflow();
      }
    }
  });
}

// Initialise on load
document.addEventListener('DOMContentLoaded', init);
