
// DDoS Attack Data Types and Service

export interface DDoSAttack {
  id: string
  timestamp: number
  sourceLat: number
  sourceLng: number
  targetLat: number
  targetLng: number
  sourceCountry: string
  targetCountry: string
  attackType: string
  intensity: number // 0-100
  duration: number // in seconds
}

export interface Chakra {
  id: string
  name: string
  lat: number
  lng: number
  color: string
  baseColor: string // Healthy color
  description: string
}

// Cyberpunk color palette - 7 colors from red to purple
const CYBERPUNK_PALETTE = [
  "#ff0066", // Neon Red/Magenta
  "#ff4d00", // Neon Orange
  "#ffd700", // Neon Yellow/Gold
  "#00ff9f", // Cyan-green
  "#00b8ff", // Cyan-blue
  "#001eff", // Blue
  "#bd00ff", // Purple
  "#d600ff", // Magenta-purple
]

// Convert hex to RGB
function hexToRgb(hex: string): [number, number, number] {
  const result = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex)
  return result
    ? [
        parseInt(result[1], 16),
        parseInt(result[2], 16),
        parseInt(result[3], 16),
      ]
    : [0, 0, 0]
}

// Calculate color distance (Euclidean distance in RGB space)
function colorDistance(color1: string, color2: string): number {
  const [r1, g1, b1] = hexToRgb(color1)
  const [r2, g2, b2] = hexToRgb(color2)
  return Math.sqrt(Math.pow(r2 - r1, 2) + Math.pow(g2 - g1, 2) + Math.pow(b2 - b1, 2))
}

// Find closest cyberpunk color
function findClosestCyberpunkColor(originalColor: string): string {
  let closestColor = CYBERPUNK_PALETTE[0]
  let minDistance = Infinity

  CYBERPUNK_PALETTE.forEach(cyberpunkColor => {
    const distance = colorDistance(originalColor, cyberpunkColor)
    if (distance < minDistance) {
      minDistance = distance
      closestColor = cyberpunkColor
    }
  })

  return closestColor
}

// Earth's 7 Chakras - each gets a unique cyberpunk color from red to purple
export const CHAKRAS: Chakra[] = [
  { 
    id: "root", 
    name: "Root Chakra (Muladhara)", 
    lat: 41.41, 
    lng: -122.19, // Mt. Shasta, USA
    color: CYBERPUNK_PALETTE[0], // Neon Red/Magenta
    baseColor: CYBERPUNK_PALETTE[0],
    description: "Stability, Security"
  },
  { 
    id: "sacral", 
    name: "Sacral Chakra (Swadhisthana)", 
    lat: -15.92, 
    lng: -69.33, // Lake Titicaca, Peru/Bolivia
    color: CYBERPUNK_PALETTE[1], // Neon Orange
    baseColor: CYBERPUNK_PALETTE[1],
    description: "Creativity, Emotion"
  },
  { 
    id: "solar", 
    name: "Solar Plexus (Manipura)", 
    lat: -25.34, 
    lng: 131.03, // Uluru, Australia
    color: CYBERPUNK_PALETTE[2], // Neon Yellow/Gold
    baseColor: CYBERPUNK_PALETTE[2],
    description: "Personal Power, Will"
  },
  { 
    id: "heart", 
    name: "Heart Chakra (Anahata)", 
    lat: 51.14, 
    lng: -2.71, // Glastonbury, UK
    color: CYBERPUNK_PALETTE[3], // Cyan-green
    baseColor: CYBERPUNK_PALETTE[3],
    description: "Love, Compassion"
  },
  { 
    id: "throat", 
    name: "Throat Chakra (Vishuddha)", 
    lat: 29.97, 
    lng: 31.13, // Great Pyramid, Egypt
    color: CYBERPUNK_PALETTE[4], // Cyan-blue
    baseColor: CYBERPUNK_PALETTE[4],
    description: "Communication, Truth"
  },
  { 
    id: "third-eye", 
    name: "Third Eye (Ajna)", 
    lat: 32.0, 
    lng: 53.0, // Floating location, often cited as Kuh-e Malek Siah or shifting. Placing in Middle East/Asia bridge.
    color: CYBERPUNK_PALETTE[5], // Blue
    baseColor: CYBERPUNK_PALETTE[5],
    description: "Intuition, Insight"
  },
  { 
    id: "crown", 
    name: "Crown Chakra (Sahasrara)", 
    lat: 31.06, 
    lng: 81.31, // Mt. Kailash, Tibet
    color: CYBERPUNK_PALETTE[6], // Purple
    baseColor: CYBERPUNK_PALETTE[6],
    description: "Spiritual Connection"
  }
]

// Major cities coordinates for realistic attack simulation
const MAJOR_CITIES = [
  { name: "New York", lat: 40.7128, lng: -74.0060, country: "United States" },
  { name: "London", lat: 51.5074, lng: -0.1278, country: "United Kingdom" },
  { name: "Tokyo", lat: 35.6762, lng: 139.6503, country: "Japan" },
  { name: "Beijing", lat: 39.9042, lng: 116.4074, country: "China" },
  { name: "Moscow", lat: 55.7558, lng: 37.6173, country: "Russia" },
  { name: "Paris", lat: 48.8566, lng: 2.3522, country: "France" },
  { name: "Berlin", lat: 52.5200, lng: 13.4050, country: "Germany" },
  { name: "Mumbai", lat: 19.0760, lng: 72.8777, country: "India" },
  { name: "São Paulo", lat: -23.5505, lng: -46.6333, country: "Brazil" },
  { name: "Sydney", lat: -33.8688, lng: 151.2093, country: "Australia" },
  { name: "Dubai", lat: 25.2048, lng: 55.2708, country: "United Arab Emirates" },
  { name: "Singapore", lat: 1.3521, lng: 103.8198, country: "Singapore" },
  { name: "Seoul", lat: 37.5665, lng: 126.9780, country: "South Korea" },
  { name: "Mexico City", lat: 19.4326, lng: -99.1332, country: "Mexico" },
  { name: "Cairo", lat: 30.0444, lng: 31.2357, country: "Egypt" },
  { name: "Lagos", lat: 6.5244, lng: 3.3792, country: "Nigeria" },
  { name: "Bangkok", lat: 13.7563, lng: 100.5018, country: "Thailand" },
  { name: "Jakarta", lat: -6.2088, lng: 106.8456, country: "Indonesia" },
  { name: "Istanbul", lat: 41.0082, lng: 28.9784, country: "Turkey" },
  { name: "Buenos Aires", lat: -34.6037, lng: -58.3816, country: "Argentina" },
]

const ATTACK_TYPES = [
  "UDP Flood",
  "TCP SYN Flood",
  "HTTP Flood",
  "ICMP Flood",
  "DNS Amplification",
  "NTP Amplification",
]

function getRandomCity() {
  return MAJOR_CITIES[Math.floor(Math.random() * MAJOR_CITIES.length)]
}

function getRandomIntensity(): number {
  const rand = Math.random()
  if (rand < 0.1) return Math.random() * 30 + 70 
  if (rand < 0.4) return Math.random() * 30 + 40 
  return Math.random() * 40 
}

export function generateMockAttack(): DDoSAttack {
  const source = getRandomCity()
  const target = getRandomCity()
  
  const sourceLat = source.lat + (Math.random() - 0.5) * 2
  const sourceLng = source.lng + (Math.random() - 0.5) * 2
  const targetLat = target.lat + (Math.random() - 0.5) * 2
  const targetLng = target.lng + (Math.random() - 0.5) * 2

  return {
    id: `attack-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
    timestamp: Date.now(),
    sourceLat,
    sourceLng,
    targetLat,
    targetLng,
    sourceCountry: source.country,
    targetCountry: target.country,
    attackType: ATTACK_TYPES[Math.floor(Math.random() * ATTACK_TYPES.length)],
    intensity: getRandomIntensity(),
    duration: Math.random() * 300 + 60,
  }
}

/**
 * Simulate real-time DDoS data feed
 */
export class DDoSDataService {
  private attacks: DDoSAttack[] = []
  private subscribers: Set<(attacks: DDoSAttack[]) => void> = new Set()
  private intervalId: NodeJS.Timeout | null = null

  constructor() {
    for (let i = 0; i < 15; i++) {
      this.attacks.push(generateMockAttack())
    }
  }

  subscribe(callback: (attacks: DDoSAttack[]) => void) {
    this.subscribers.add(callback)
    callback([...this.attacks])
    
    return () => {
      this.subscribers.delete(callback)
    }
  }

  startUpdates(intervalMs: number = 1500) { // Faster updates for chaotic feel
    if (this.intervalId) return

    this.intervalId = setInterval(() => {
      const fiveMinutesAgo = Date.now() - 5 * 60 * 1000
      this.attacks = this.attacks.filter(attack => attack.timestamp > fiveMinutesAgo)

      const newAttacksCount = Math.floor(Math.random() * 4) + 1
      for (let i = 0; i < newAttacksCount; i++) {
        this.attacks.push(generateMockAttack())
      }

      this.attacks.forEach(attack => {
        if (Math.random() < 0.2) {
          attack.intensity = getRandomIntensity()
        }
      })

      this.subscribers.forEach(callback => callback([...this.attacks]))
    }, intervalMs)
  }

  stopUpdates() {
    if (this.intervalId) {
      clearInterval(this.intervalId)
      this.intervalId = null
    }
  }
}

export const ddosDataService = new DDoSDataService()
