"use client"

import { useEffect, useRef, useState, useMemo } from "react"
import * as d3 from "d3"
import * as d3Geo from "d3-geo"
import { feature } from "topojson-client"
import { DDoSAttack, ddosDataService, CHAKRAS, Chakra } from "@/lib/ddos-data"

interface DDoSWorldMapProps {
  width?: number
  height?: number
}

interface MapPoint {
  x: number
  y: number
  r: number
}

interface DynamicChakra extends Chakra {
  cx: number
  cy: number
  health: number
}

export function DDoSWorldMap({ width: propWidth, height: propHeight }: DDoSWorldMapProps) {
  const svgRef = useRef<SVGSVGElement>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const [attacks, setAttacks] = useState<DDoSAttack[]>([])
  const [isClient, setIsClient] = useState(false)
  const [mapPoints, setMapPoints] = useState<MapPoint[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [dimensions, setDimensions] = useState({ width: propWidth || 1200, height: propHeight || 600 })
  
  // Responsive sizing
  useEffect(() => {
    if (!isClient) return
    
    const updateDimensions = () => {
      if (containerRef.current) {
        const rect = containerRef.current.getBoundingClientRect()
        const newWidth = propWidth || Math.min(rect.width - 32, 1200) // Account for padding
        const newHeight = propHeight || Math.min((newWidth * 0.5), 600) // Maintain aspect ratio
        setDimensions({ width: newWidth, height: newHeight })
      } else {
        setDimensions({ 
          width: propWidth || Math.min(window.innerWidth - 32, 1200), 
          height: propHeight || Math.min((window.innerWidth - 32) * 0.5, 600) 
        })
      }
    }
    
    updateDimensions()
    window.addEventListener('resize', updateDimensions)
    return () => window.removeEventListener('resize', updateDimensions)
  }, [isClient, propWidth, propHeight])
  
  const { width, height } = dimensions
  
  // Animation refs
  const requestRef = useRef<number>(0)
  const timeRef = useRef<number>(0)
  const snakeProgressRef = useRef<number>(0)
  const dotsCacheRef = useRef<Map<string, { element: d3.Selection<SVGRectElement, MapPoint, null, undefined>; data: MapPoint }>>(new Map())
  const lastUpdateRef = useRef<number>(0)
  const lastChakraUpdateRef = useRef<number>(0)
  const cachedChakrasRef = useRef<DynamicChakra[]>([])
  const lastAttacksRef = useRef<DDoSAttack[]>([])
  const gradientsInitializedRef = useRef<boolean>(false)

  useEffect(() => {
    setIsClient(true)
  }, [])

  // Optimized World Map Grid Point Generation with Responsive Step Size
  useEffect(() => {
    if (!isClient || width === 0 || height === 0) return

    setIsLoading(true)
    
    const projection = d3Geo.geoMercator()
      .scale(width / 6.5)
      .translate([width / 2, height / 2])
      .center([0, 20])

    // Adaptive step size based on screen size (larger step = fewer points = faster)
    const isMobile = width < 768
    const step = isMobile ? 10 : width < 1024 ? 8 : 6 // Larger step on smaller screens
    
    // Load world atlas and generate map with chunked processing for better performance
    d3.json("https://cdn.jsdelivr.net/npm/world-atlas@2/countries-110m.json")
      .then((worldData: unknown) => {
        if (!worldData || typeof worldData !== 'object') {
          setIsLoading(false)
          return
        }

        const countries = feature(worldData as Parameters<typeof feature>[0], (worldData as { objects: { countries: unknown } }).objects.countries as Parameters<typeof feature>[1])
        const points: MapPoint[] = []
        
        // Chunked processing for better performance, especially on mobile
        const chunkSize = isMobile ? 50 : 30
        let currentY = 0
        
        const processChunk = () => {
          const endY = Math.min(currentY + chunkSize, height)
          
          for (let y = currentY; y < endY; y += step) {
            for (let x = 0; x <= width; x += step) {
              const inverted = projection.invert?.([x, y])
              if (inverted && d3Geo.geoContains(countries, inverted)) {
                points.push({ x, y, r: isMobile ? 1 : 1.5 }) // Smaller dots on mobile
              }
            }
          }
          
          currentY = endY
          
          // Update points progressively for faster perceived loading
          if (points.length > 0) {
            setMapPoints([...points])
          }
          
          if (currentY < height) {
            // Use requestAnimationFrame for smooth processing
            requestAnimationFrame(processChunk)
          } else {
            setIsLoading(false)
          }
        }
        
        // Start processing
        processChunk()
      })
      .catch(() => {
        setIsLoading(false)
      })
  }, [isClient, width, height])

  // Subscribe to data
  useEffect(() => {
    const unsubscribe = ddosDataService.subscribe(setAttacks)
    ddosDataService.startUpdates(2000)
    return () => {
      unsubscribe()
      ddosDataService.stopUpdates()
    }
  }, [])

  // Memoized chakra calculation - allows multiple chakras of same type, but only one crown
  const calculateDynamicChakras = useMemo(() => {
    return (attacks: DDoSAttack[], projection: d3Geo.GeoProjection): DynamicChakra[] => {
      if (attacks.length === 0) {
        return CHAKRAS.map((chakra, i) => {
          const lng = -150 + (i * 50)
          const lat = -30 + (i % 3) * 30
          const [cx, cy] = projection([lng, lat]) || [width/2, height/2]
          return { ...chakra, cx, cy, health: 1 }
        })
      }

      // Use DBSCAN-like clustering for more organic grouping
      const clusters: DDoSAttack[][] = []
      const processed = new Set<string>()
      const minClusterSize = 2
      const maxDistance = 25 // degrees

      // Simple clustering: group nearby attacks
      attacks.forEach(attack => {
        if (processed.has(attack.id)) return
        
        const cluster: DDoSAttack[] = [attack]
        processed.add(attack.id)
        
        // Find nearby attacks
        attacks.forEach(other => {
          if (processed.has(other.id)) return
          const dist = Math.sqrt(
            Math.pow(attack.targetLat - other.targetLat, 2) + 
            Math.pow(attack.targetLng - other.targetLng, 2)
          )
          if (dist < maxDistance) {
            cluster.push(other)
            processed.add(other.id)
          }
        })
        
        if (cluster.length >= minClusterSize) {
          clusters.push(cluster)
        }
      })

      // Add remaining unclustered attacks as individual clusters
      attacks.forEach(attack => {
        if (!processed.has(attack.id)) {
          clusters.push([attack])
        }
      })

      // Sort clusters by size (largest first) for better distribution
      clusters.sort((a, b) => b.length - a.length)

      // Create chakras from clusters - allow multiple of same type
      const chakras: DynamicChakra[] = []
      const chakraTypes = CHAKRAS.filter(c => c.id !== 'crown') // Exclude crown from rotation
      const crownChakra = CHAKRAS.find(c => c.id === 'crown')!

      clusters.forEach((cluster, i) => {
        const avgLat = cluster.reduce((sum, a) => sum + a.targetLat, 0) / cluster.length
        const avgLng = cluster.reduce((sum, a) => sum + a.targetLng, 0) / cluster.length
        const totalIntensity = cluster.reduce((sum, a) => sum + a.intensity, 0)
        
        const [cx, cy] = projection([avgLng, avgLat]) || [width/2, height/2]
        const health = Math.max(0.2, 1 - (totalIntensity / (cluster.length * 100)))
        
        // Rotate through chakra types (except crown)
        const chakraTemplate = chakraTypes[i % chakraTypes.length]
        
        chakras.push({
          ...chakraTemplate,
          id: `${chakraTemplate.id}-${i}`, // Unique ID for multiple of same type
          cx,
          cy,
          health
        })
      })

      // Always add ONE crown chakra at the end (highest point or last cluster)
      if (chakras.length > 0) {
        // Find the northernmost chakra position or use the last cluster
        const lastCluster = clusters[clusters.length - 1] || clusters[0]
        const avgLat = lastCluster.reduce((sum, a) => sum + a.targetLat, 0) / lastCluster.length
        const avgLng = lastCluster.reduce((sum, a) => sum + a.targetLng, 0) / lastCluster.length
        
        // Or find the northernmost existing chakra
        const northernmost = chakras.reduce((prev, curr) => 
          curr.cy < prev.cy ? curr : prev
        )
        
        chakras.push({
          ...crownChakra,
          id: 'crown', // Always unique
          cx: northernmost.cx,
          cy: northernmost.cy - 50, // Place crown above
          health: 0.9
        })
      } else {
        // Fallback: add default crown if no clusters
        const [cx, cy] = projection([0, 60]) || [width/2, height/2]
        chakras.push({
          ...crownChakra,
          id: 'crown',
          cx,
          cy,
          health: 1
        })
      }

      return chakras
    }
  }, [width, height])

  // Animation & Logic Loop
  useEffect(() => {
    if (!svgRef.current || mapPoints.length === 0) return

    const svg = d3.select(svgRef.current)
    const projection = d3Geo.geoMercator()
      .scale(width / 6.5)
      .translate([width / 2, height / 2])
      .center([0, 20])

    // Layers
    let backgroundLayer = svg.select<SVGGElement>(".background-layer")
    let pulseLayer = svg.select<SVGGElement>(".pulse-layer")
    let snakeLayer = svg.select<SVGGElement>(".snake-layer")
    let chakraLayer = svg.select<SVGGElement>(".chakra-layer")
    let attackLayer = svg.select<SVGGElement>(".attack-layer")

    if (backgroundLayer.empty()) {
      backgroundLayer = svg.append("g").attr("class", "background-layer")
      pulseLayer = svg.append("g").attr("class", "pulse-layer")
      snakeLayer = svg.append("g").attr("class", "snake-layer")
      chakraLayer = svg.append("g").attr("class", "chakra-layer")
      attackLayer = svg.append("g").attr("class", "attack-layer")
    }

    // Initial render of dots (only once)
    if (dotsCacheRef.current.size === 0 && mapPoints.length > 0) {
      const dots = backgroundLayer.selectAll("rect.map-dot").data(mapPoints)
      dots.enter()
        .append("rect")
        .attr("class", "map-dot")
        .attr("x", d => d.x - d.r)
        .attr("y", d => d.y - d.r)
        .attr("width", d => d.r * 2)
        .attr("height", d => d.r * 2)
        .attr("fill", "#2d3748")
        .attr("opacity", 0.5)
        .each(function(d) {
          const key = `${d.x},${d.y}`
          dotsCacheRef.current.set(key, { element: d3.select(this), data: d })
        })
    }

    const animate = (time: number) => {
      const now = time * 0.001
      timeRef.current = now
      
      // Adaptive throttling: lower FPS on mobile for better performance
      const isMobile = width < 768
      const throttleTime = isMobile ? 0.05 : 0.033 // ~20fps on mobile, ~30fps on desktop
      
      if (now - lastUpdateRef.current < throttleTime) {
        requestRef.current = requestAnimationFrame(animate)
        return
      }
      lastUpdateRef.current = now
      
      snakeProgressRef.current = (snakeProgressRef.current + 0.002) % 1

      // Cache chakras - only recalculate every 500ms or when attacks change significantly
      const attacksChanged = attacks.length !== lastAttacksRef.current.length
      if (now - lastChakraUpdateRef.current > 0.5 || attacksChanged || cachedChakrasRef.current.length === 0) {
        // Calculate new chakras at their final positions (no interpolation)
        cachedChakrasRef.current = calculateDynamicChakras(attacks, projection)
        lastChakraUpdateRef.current = now
        lastAttacksRef.current = attacks
      }
      const currentChakras = cachedChakrasRef.current

      // Simplified chakra pulse effect - reduce DOM operations
      pulseLayer.selectAll("*").remove()
      
      currentChakras.forEach((chakra, chakraIndex) => {
        const pulsePhase = (now * 2 + chakraIndex * 0.5) % (Math.PI * 2)
        const growFactor = (Math.sin(pulsePhase) + 1) / 2
        const shineIntensity = Math.sin(pulsePhase * 2) * 0.5 + 0.5
        
        const baseSize = 8
        const maxSize = 20 // Reduced from 25
        const currentSize = baseSize + (maxSize - baseSize) * growFactor
        
        // Single glow ring (removed extra layers for performance)
        pulseLayer.append("circle")
          .attr("cx", chakra.cx)
          .attr("cy", chakra.cy)
          .attr("r", currentSize * 1.5)
          .attr("fill", chakra.color)
          .attr("opacity", shineIntensity * 0.5)
          .attr("filter", "url(#glow)")
      })

      // Update dots based on chakra proximity (cyberpunk colors)
      if (currentChakras.length > 0 && dotsCacheRef.current.size > 0) {
        const isMobile = width < 768
        const totalIntensity = attacks.reduce((acc, curr) => acc + curr.intensity, 0)
        const sicknessLevel = Math.min(totalIntensity / 500, 1)
        const checkRadius = isMobile ? 60 : 80 // Smaller radius on mobile
        let updateCount = 0
        const maxUpdatesPerFrame = isMobile ? 200 : 500 // Limit updates on mobile

        dotsCacheRef.current.forEach(({ element, data }) => {
          // Skip updates on mobile if we've hit the limit
          if (isMobile && updateCount >= maxUpdatesPerFrame) return
          updateCount++
          let maxProximityEffect = 0
          let closestChakraColor = "#00ff9f"
          
          currentChakras.forEach(chakra => {
            const dist = Math.sqrt(Math.pow(data.x - chakra.cx, 2) + Math.pow(data.y - chakra.cy, 2))
            if (dist < checkRadius) {
              const proximity = 1 - (dist / checkRadius)
              if (proximity > maxProximityEffect) {
                maxProximityEffect = proximity
                closestChakraColor = chakra.color
              }
            }
          })

          if (maxProximityEffect > 0.1) {
            // Shine effect near chakras
            const baseColor = d3.interpolateRgb("#001eff", "#00b8ff")(Math.sin(data.x * 0.01 + now) * 0.5 + 0.5)
            const shineColor = d3.interpolateRgb(baseColor, closestChakraColor)(maxProximityEffect)
            const scale = 1 + maxProximityEffect * 0.6
            const opacity = 0.5 + maxProximityEffect * 0.5
            
            element
              .attr("fill", shineColor)
              .attr("opacity", opacity)
              .attr("width", data.r * 2 * scale)
              .attr("height", data.r * 2 * scale)
              .attr("x", data.x - data.r * scale)
              .attr("y", data.y - data.r * scale)
          } else {
            // Normal state with cyberpunk colors
            const baseColor = d3.interpolateRgb("#001eff", "#00b8ff")(Math.sin(data.x * 0.01 + now) * 0.5 + 0.5)
            const darkColor = d3.interpolateRgb("#001eff", "#000000")(sicknessLevel * 0.3)
            const finalColor = d3.interpolateRgb(baseColor, darkColor)(sicknessLevel)
            
            element
              .attr("fill", finalColor)
              .attr("opacity", 0.4)
              .attr("width", data.r * 2)
              .attr("height", data.r * 2)
              .attr("x", data.x - data.r)
              .attr("y", data.y - data.r)
          }
        })
      }

      // Generate snake path - ensure sequential connection through all chakras
      // Sort chakras to ensure sequential order
      const sortedChakrasForPath = [...currentChakras].sort((a, b) => {
        // Sort by position along a logical path (e.g., by latitude or path order)
        return a.cy - b.cy || a.cx - b.cx
      })
      
      // Ensure we visit all chakras in sequence, closing the loop
      const pathChakras = [...sortedChakrasForPath, sortedChakrasForPath[0]]
      
      const lineGenerator = d3.line<DynamicChakra>()
        .x(d => d.cx)
        .y(d => d.cy)
        .curve(d3.curveCatmullRom.alpha(0.5))

      const pathData = lineGenerator(pathChakras)
      if (!pathData) {
        requestRef.current = requestAnimationFrame(animate)
        return
      }
      
      const tempPath = document.createElementNS("http://www.w3.org/2000/svg", "path")
      tempPath.setAttribute("d", pathData)
      const totalLength = tempPath.getTotalLength()
      
      if (totalLength === 0) {
        requestRef.current = requestAnimationFrame(animate)
        return
      }
      
      // Reduced sample count for performance
      const sampleCount = 200
      const snakePoints: Array<{ x: number; y: number; angle: number; index: number }> = []

      for (let i = 0; i < sampleCount; i++) {
        const point = tempPath.getPointAtLength((i / sampleCount) * totalLength)
        const nextPoint = tempPath.getPointAtLength(Math.min((i + 1) / sampleCount * totalLength, totalLength))
        const angle = Math.atan2(nextPoint.y - point.y, nextPoint.x - point.x)
        snakePoints.push({ x: point.x, y: point.y, angle, index: i })
      }

      // Calculate chakra positions along the path first (needed for pause zones)
      const chakraIndicesForPause: number[] = []
      sortedChakrasForPath.forEach((chakra) => {
        let minDist = Infinity
        let closestIndex = 0
        snakePoints.forEach((pt, i) => {
          const dist = Math.sqrt(Math.pow(pt.x - chakra.cx, 2) + Math.pow(pt.y - chakra.cy, 2))
          if (dist < minDist) {
            minDist = dist
            closestIndex = i
          }
        })
        chakraIndicesForPause.push(closestIndex)
      })

      // Add pause zones at chakras (expand the index range to create pause effect)
      const chakraPauseZones: Array<{ start: number; end: number; chakra: DynamicChakra }> = []
      chakraIndicesForPause.forEach((idx, i) => {
        const pauseRadius = 15 // Points around chakra to pause
        chakraPauseZones.push({
          start: Math.max(0, idx - pauseRadius),
          end: Math.min(snakePoints.length - 1, idx + pauseRadius),
          chakra: sortedChakrasForPath[i]
        })
      })

      // Render DNA Snake - Enhanced trippy movement with pauses at chakras
      const strand1Data: [number, number][] = []
      const strand2Data: [number, number][] = []
      const baseAmplitude = 12
      const baseFrequency = 1.2
      const speed = 5

      snakePoints.forEach((pt, idx) => {
        const progress = idx / snakePoints.length
        
        // Check if we're in a pause zone (near a chakra)
        let inPauseZone = false
        let pauseIntensity = 0
        chakraPauseZones.forEach(zone => {
          if (idx >= zone.start && idx <= zone.end) {
            inPauseZone = true
            const distFromCenter = Math.abs(idx - (zone.start + zone.end) / 2)
            pauseIntensity = 1 - (distFromCenter / ((zone.end - zone.start) / 2))
          }
        })
        
        // Slow down movement near chakras (pause effect)
        const pauseFactor = inPauseZone ? 0.3 + pauseIntensity * 0.2 : 1
        const effectiveSpeed = speed * pauseFactor
        
        // Multiple frequency waves for trippy, organic movement
        const energyPulse = 1 + Math.sin(progress * Math.PI * 6 + now * 2) * 0.4
        const amplitude = baseAmplitude * energyPulse * (1 + pauseIntensity * 0.3) // Amplify near chakras
        
        // Variable frequency with distance-based organic variation
        const frequencyVariation = 1 + Math.sin(progress * Math.PI * 3 + now * 1.5) * 0.3
        const distanceVariation = Math.sin(pt.index * 0.05) * 0.1 // Distance-based variation
        const frequency = baseFrequency * frequencyVariation * (1 + distanceVariation)
        
        // Primary spiral wave
        const primaryWave = Math.sin(pt.index * frequency - now * effectiveSpeed) * amplitude
        
        // Secondary harmonic for more organic undulation
        const secondaryWave = Math.sin(pt.index * frequency * 1.7 - now * effectiveSpeed * 1.3) * (amplitude * 0.3)
        
        // Tertiary wave for subtle kundalini-like coiling
        const tertiaryWave = Math.cos(pt.index * frequency * 0.5 - now * effectiveSpeed * 0.7) * (amplitude * 0.2)
        
        // Fourth wave for extra trippy effect
        const quaternaryWave = Math.sin(pt.index * frequency * 2.5 - now * effectiveSpeed * 1.7) * (amplitude * 0.15)
        
        const waveOffset = primaryWave + secondaryWave + tertiaryWave + quaternaryWave
        
        // Enhanced dynamic path deviation with distance-based variation
        const pathDeviation1 = Math.sin(pt.index * 0.08 + now * 1.5) * 4
        const pathDeviation2 = Math.cos(pt.index * 0.12 + now * 2) * 2.5
        const distanceDeviation = Math.sin(pt.index * 0.03) * 1.5 // Distance-based organic variation
        const pathDeviation = pathDeviation1 + pathDeviation2 + distanceDeviation
        
        const devX = Math.cos(pt.angle + Math.PI / 2) * pathDeviation
        const devY = Math.sin(pt.angle + Math.PI / 2) * pathDeviation
        
        // Perpendicular vectors with enhanced rotation for trippy feel
        const angleVariation = Math.sin(pt.index * 0.15 + now * 0.8) * 0.08
        const distanceAngleVariation = Math.cos(pt.index * 0.04) * 0.05 // Distance-based angle variation
        const perpX = Math.sin(pt.angle + angleVariation + distanceAngleVariation) * waveOffset
        const perpY = -Math.cos(pt.angle + angleVariation + distanceAngleVariation) * waveOffset
        
        // Apply deviation to base position (makes path undulate like a serpent)
        const baseX = pt.x + devX
        const baseY = pt.y + devY
        
        strand1Data.push([baseX + perpX, baseY + perpY])
        strand2Data.push([baseX - perpX, baseY - perpY])
      })

      snakeLayer.selectAll("*").remove()

      // Use the already calculated chakra indices
      const chakraIndices = chakraIndicesForPause

      // Sort indices to get order along path
      const sortedIndices = [...chakraIndices].sort((a, b) => a - b)
      const sortedChakras = sortedIndices.map(idx => {
        const originalIdx = chakraIndices.indexOf(idx)
        return sortedChakrasForPath[originalIdx]
      })

      // Define gradients and filters
      const defs = svg.select("defs")
      if (defs.empty()) {
        svg.append("defs")
      }

      // Remove old segment and connection gradients
      defs.selectAll("[id^='segmentGradient']").remove()
      defs.selectAll("[id^='connectionGradient']").remove()
      defs.selectAll("[id^='overlayGradient']").remove()
      defs.selectAll("[id^='attackGradient']").remove()


      // Add enhanced glow filters if not exists
      if (defs.select("#glow").empty()) {
        const filter = defs.append("filter").attr("id", "glow")
        filter.append("feGaussianBlur").attr("stdDeviation", "3").attr("result", "coloredBlur")
        const feMerge = filter.append("feMerge")
        feMerge.append("feMergeNode").attr("in", "coloredBlur")
        feMerge.append("feMergeNode").attr("in", "SourceGraphic")
        
        // Enhanced glow for chakras
        const enhancedGlow = defs.append("filter").attr("id", "enhancedGlow")
        enhancedGlow.append("feGaussianBlur").attr("stdDeviation", "5").attr("result", "coloredBlur")
        const feMerge2 = enhancedGlow.append("feMerge")
        feMerge2.append("feMergeNode").attr("in", "coloredBlur")
        feMerge2.append("feMergeNode").attr("in", "SourceGraphic")
        
        // Psychedelic intense glow
        const psychedelicGlow = defs.append("filter").attr("id", "psychedelicGlow")
        psychedelicGlow.append("feGaussianBlur").attr("stdDeviation", "8").attr("result", "coloredBlur")
        const feMerge3 = psychedelicGlow.append("feMerge")
        feMerge3.append("feMergeNode").attr("in", "coloredBlur")
        feMerge3.append("feMergeNode").attr("in", "SourceGraphic")
        
        // Ultra intense glow for snake head
        const ultraGlow = defs.append("filter").attr("id", "ultraGlow")
        ultraGlow.append("feGaussianBlur").attr("stdDeviation", "12").attr("result", "coloredBlur")
        const feMerge4 = ultraGlow.append("feMerge")
        feMerge4.append("feMergeNode").attr("in", "coloredBlur")
        feMerge4.append("feMergeNode").attr("in", "SourceGraphic")
      }

      const strandLine = d3.line().curve(d3.curveBasis)

      // Optimized connection rendering - only nearby chakras, single line per connection
      const connectionLayer = svg.select<SVGGElement>(".connection-layer")
      if (connectionLayer.empty()) {
        svg.append("g").attr("class", "connection-layer")
      }
      
      connectionLayer.selectAll("*").remove()
      
      // Only render connections between adjacent chakras or within distance threshold
      const maxConnectionDistance = 300 // Limit connections to nearby chakras
      currentChakras.forEach((chakraA, i) => {
        currentChakras.forEach((chakraB, j) => {
          if (i >= j) return // Avoid duplicates
          
          // Distance check - only connect nearby chakras
          const dist = Math.sqrt(Math.pow(chakraA.cx - chakraB.cx, 2) + Math.pow(chakraA.cy - chakraB.cy, 2))
          if (dist > maxConnectionDistance) return
          
          const pulsePhase = (now * 1.5 + (i + j) * 0.3) % (Math.PI * 2)
          const pulseOpacity = (Math.sin(pulsePhase) + 1) / 2 * 0.3 + 0.15
          const pulseWidth = 1 + Math.sin(pulsePhase * 2) * 0.3
          
          // Single connection line with gradient (no overlays for performance)
          const connectionGradientId = `connectionGradient-${i}-${j}`
          
          // Reuse gradient if it exists, or create it
          if (!gradientsInitializedRef.current || !defs.select(`#${connectionGradientId}`).node()) {
            const connGradient = defs.append("linearGradient")
              .attr("id", connectionGradientId)
              .attr("gradientUnits", "userSpaceOnUse")
              .attr("x1", chakraA.cx)
              .attr("y1", chakraA.cy)
              .attr("x2", chakraB.cx)
              .attr("y2", chakraB.cy)
            
            const primaryMidColor = d3.interpolateRgb(chakraA.color, chakraB.color)(0.5)
            
            connGradient.append("stop")
              .attr("offset", "0%")
              .attr("stop-color", chakraA.color)
            
            connGradient.append("stop")
              .attr("offset", "50%")
              .attr("stop-color", primaryMidColor)
            
            connGradient.append("stop")
              .attr("offset", "100%")
              .attr("stop-color", chakraB.color)
          }
          
          // Single connection line
          connectionLayer.append("line")
            .attr("x1", chakraA.cx)
            .attr("y1", chakraA.cy)
            .attr("x2", chakraB.cx)
            .attr("y2", chakraB.cy)
            .attr("stroke", `url(#${connectionGradientId})`)
            .attr("stroke-width", pulseWidth * 1.5)
            .attr("opacity", pulseOpacity)
            .attr("filter", "url(#glow)")
        })
      })
      
      gradientsInitializedRef.current = true

      // Optimized attack line rendering - limit number and simplify
      attackLayer.selectAll("*").remove()
      
      // Only render most recent/intense attacks (max 10 for performance)
      const maxAttacksToRender = 10
      const topAttacks = attacks
        .sort((a, b) => b.intensity - a.intensity)
        .slice(0, maxAttacksToRender)
      
      topAttacks.forEach((attack, attackIdx) => {
        const [sourceX, sourceY] = projection([attack.sourceLng, attack.sourceLat]) || [0, 0]
        const [targetX, targetY] = projection([attack.targetLng, attack.targetLat]) || [0, 0]
        
        if (!sourceX || !sourceY || !targetX || !targetY) return
        
        // Simplified chakra detection - find nearest target chakra only
        let nearestChakra: DynamicChakra | null = null
        let minDist = Infinity
        
        for (const chakra of currentChakras) {
          const dist = Math.sqrt(Math.pow(targetX - chakra.cx, 2) + Math.pow(targetY - chakra.cy, 2))
          if (dist < minDist) {
            minDist = dist
            nearestChakra = chakra
          }
        }
        
        const attackColor = nearestChakra !== null ? nearestChakra.color : "#ff0066"
        const intensityFactor = attack.intensity / 100
        const attackOpacity = 0.2 + intensityFactor * 0.4
        const attackWidth = 0.5 + intensityFactor * 1
        
        // Simple line without gradient (better performance)
        attackLayer.append("line")
          .attr("x1", sourceX)
          .attr("y1", sourceY)
          .attr("x2", targetX)
          .attr("y2", targetY)
          .attr("stroke", attackColor)
          .attr("stroke-width", attackWidth)
          .attr("opacity", attackOpacity * (0.5 + Math.sin(now * 2 + attackIdx) * 0.5))
          .attr("stroke-dasharray", "3,3")
      })

      // Split snake into segments between each pair of chakras with trippy interpolation
      for (let segIdx = 0; segIdx < sortedIndices.length; segIdx++) {
        const startIdx = sortedIndices[segIdx]
        const endIdx = segIdx === sortedIndices.length - 1 
          ? snakePoints.length - 1 
          : sortedIndices[segIdx + 1]
        
        const chakraA = sortedChakras[segIdx]
        const chakraB = segIdx === sortedChakras.length - 1 
          ? sortedChakras[0] 
          : sortedChakras[segIdx + 1]

        // Extract segment data
        const segmentStrand1: [number, number][] = []
        const segmentStrand2: [number, number][] = []
        
        for (let i = startIdx; i <= endIdx; i++) {
          if (strand1Data[i] && strand2Data[i]) {
            segmentStrand1.push(strand1Data[i])
            segmentStrand2.push(strand2Data[i])
          }
        }

        if (segmentStrand1.length < 2) continue

        // Create rainbow gradient based on connected chakras
        const gradientId1 = `segmentGradient1-${segIdx}`
        const gradientId2 = `segmentGradient2-${segIdx}`
        const overlayGradientId1 = `overlayGradient1-${segIdx}`
        const overlayGradientId2 = `overlayGradient2-${segIdx}`
        
        const segStart1 = segmentStrand1[0]
        const segEnd1 = segmentStrand1[segmentStrand1.length - 1]
        
        // Main gradient: pure chakra color rainbow from chakraA to chakraB
        const g1 = defs.append("linearGradient")
          .attr("id", gradientId1)
          .attr("gradientUnits", "userSpaceOnUse")
          .attr("x1", segStart1[0])
          .attr("y1", segStart1[1])
          .attr("x2", segEnd1[0])
          .attr("y2", segEnd1[1])
        
        // Create smooth rainbow transition between chakra colors
        const gradientSteps = 8
        for (let i = 0; i <= gradientSteps; i++) {
          const t = i / gradientSteps
          const color = d3.interpolateRgb(chakraA.color, chakraB.color)(t)
          g1.append("stop")
            .attr("offset", `${t * 100}%`)
            .attr("stop-color", color)
        }

        // Overlay gradient: brightened version for glow effect
        const og1 = defs.append("linearGradient")
          .attr("id", overlayGradientId1)
          .attr("gradientUnits", "userSpaceOnUse")
          .attr("x1", segStart1[0])
          .attr("y1", segStart1[1])
          .attr("x2", segEnd1[0])
          .attr("y2", segEnd1[1])
        
        const brightA = d3.rgb(chakraA.color).brighter(1.2)
        const brightB = d3.rgb(chakraB.color).brighter(1.2)
        
        for (let i = 0; i <= gradientSteps; i++) {
          const t = i / gradientSteps
          const color = d3.interpolateRgb(brightA, brightB)(t)
          og1.append("stop")
            .attr("offset", `${t * 100}%`)
            .attr("stop-color", color)
        }

        const segStart2 = segmentStrand2[0]
        const segEnd2 = segmentStrand2[segmentStrand2.length - 1]
        
        // Main gradient for strand 2: reverse direction for visual variety
        const g2 = defs.append("linearGradient")
          .attr("id", gradientId2)
          .attr("gradientUnits", "userSpaceOnUse")
          .attr("x1", segStart2[0])
          .attr("y1", segStart2[1])
          .attr("x2", segEnd2[0])
          .attr("y2", segEnd2[1])
        
        // Reverse gradient for strand 2 (chakraB to chakraA)
        for (let i = 0; i <= gradientSteps; i++) {
          const t = i / gradientSteps
          const color = d3.interpolateRgb(chakraB.color, chakraA.color)(t)
          g2.append("stop")
            .attr("offset", `${t * 100}%`)
            .attr("stop-color", color)
        }

        // Overlay gradient for strand 2
        const og2 = defs.append("linearGradient")
          .attr("id", overlayGradientId2)
          .attr("gradientUnits", "userSpaceOnUse")
          .attr("x1", segStart2[0])
          .attr("y1", segStart2[1])
          .attr("x2", segEnd2[0])
          .attr("y2", segEnd2[1])
        
        for (let i = 0; i <= gradientSteps; i++) {
          const t = i / gradientSteps
          const color = d3.interpolateRgb(brightB, brightA)(t)
          og2.append("stop")
            .attr("offset", `${t * 100}%`)
            .attr("stop-color", color)
        }

        // Simplified snake strands - single layer per strand for performance
        snakeLayer.append("path")
          .attr("d", strandLine(segmentStrand1) || "")
          .attr("fill", "none")
          .attr("stroke", `url(#${gradientId1})`)
          .attr("stroke-width", 3)
          .attr("stroke-linecap", "round")
          .attr("filter", "url(#glow)")

        snakeLayer.append("path")
          .attr("d", strandLine(segmentStrand2) || "")
          .attr("fill", "none")
          .attr("stroke", `url(#${gradientId2})`)
          .attr("stroke-width", 3)
          .attr("stroke-linecap", "round")
          .attr("filter", "url(#glow)")
      }

      // Simplified cross-links - less frequent for performance
      snakePoints.forEach((pt, i) => {
        if (i % 12 === 0) { // Reduced frequency from 8 to 12
          const p1 = strand1Data[i]
          const p2 = strand2Data[i]
          if (!p1 || !p2) return
          
          // Find segment for color
          let segmentIdx = 0
          for (let segIdx = 0; segIdx < sortedIndices.length; segIdx++) {
            const startIdx = sortedIndices[segIdx]
            const endIdx = segIdx === sortedIndices.length - 1 
              ? snakePoints.length - 1 
              : sortedIndices[segIdx + 1]
            
            if (i >= startIdx && i <= endIdx) {
              segmentIdx = segIdx
              break
            }
          }

          const chakraA = sortedChakras[segmentIdx]
          const chakraB = segmentIdx === sortedChakras.length - 1 
            ? sortedChakras[0] 
            : sortedChakras[segmentIdx + 1]
          
          const frequency = baseFrequency * 1.2
          const opacity = (Math.sin(pt.index * frequency - now * speed) + 1) / 2 * 0.6
          
          // Simplified color calculation
          const segmentStart = sortedIndices[segmentIdx]
          const segmentEnd = segmentIdx === sortedIndices.length - 1 
            ? snakePoints.length - 1 
            : sortedIndices[segmentIdx + 1]
          const segmentProgress = segmentEnd > segmentStart 
            ? (i - segmentStart) / (segmentEnd - segmentStart) 
            : 0
          const linkColor = d3.interpolateRgb(chakraA.color, chakraB.color)(segmentProgress)
          
          // Single cross-link (no overlay for performance)
          snakeLayer.append("line")
            .attr("x1", p1[0])
            .attr("y1", p1[1])
            .attr("x2", p2[0])
            .attr("y2", p2[1])
            .attr("stroke", linkColor)
            .attr("stroke-width", 1)
            .attr("opacity", opacity)
        }
      })

      // Snake head - dynamic kundalini energy
      const headIndex = Math.floor(snakeProgressRef.current * snakePoints.length)
      const headPt = snakePoints[Math.min(headIndex, snakePoints.length - 1)]
      
      if (headPt) {
        const progress = headIndex / snakePoints.length
        
        // Energy pulse at head
        const energyPulse = 1 + Math.sin(progress * Math.PI * 6 + now * 2) * 0.4
        const amplitude = baseAmplitude * energyPulse
        const frequencyVariation = 1 + Math.sin(progress * Math.PI * 3 + now * 1.5) * 0.3
        const frequency = baseFrequency * frequencyVariation
        
        const primaryWave = Math.sin(headPt.index * frequency - now * speed) * amplitude
        const secondaryWave = Math.sin(headPt.index * frequency * 1.7 - now * speed * 1.3) * (amplitude * 0.3)
        const headWave = primaryWave + secondaryWave
        
        // Path deviation
        const pathDeviation1 = Math.sin(headPt.index * 0.08 + now * 1.5) * 4
        const pathDeviation2 = Math.cos(headPt.index * 0.12 + now * 2) * 2.5
        const pathDeviation = pathDeviation1 + pathDeviation2
        
        const devX = Math.cos(headPt.angle + Math.PI / 2) * pathDeviation
        const devY = Math.sin(headPt.angle + Math.PI / 2) * pathDeviation
        
        const angleVariation = Math.sin(headPt.index * 0.15 + now * 0.8) * 0.08
        const headPerpX = Math.sin(headPt.angle + angleVariation) * headWave
        const headPerpY = -Math.cos(headPt.angle + angleVariation) * headWave
        
        const headBaseX = headPt.x + devX
        const headBaseY = headPt.y + devY
        
        // Pulsing head size for kundalini energy effect
        const headSize = 5 + Math.sin(now * 4) * 1.5
        
        // Determine which segment the head is in
        let segmentIdx = 0
        let segmentProgress = 0
        for (let segIdx = 0; segIdx < sortedIndices.length; segIdx++) {
          const startIdx = sortedIndices[segIdx]
          const endIdx = segIdx === sortedIndices.length - 1 
            ? snakePoints.length - 1 
            : sortedIndices[segIdx + 1]
          
          if (headIndex >= startIdx && headIndex <= endIdx) {
            segmentIdx = segIdx
            const segmentLength = endIdx - startIdx
            segmentProgress = segmentLength > 0 ? (headIndex - startIdx) / segmentLength : 0
            break
          }
        }
        
        // Get chakras for this segment
        const chakraA = sortedChakras[segmentIdx]
        const chakraB = segmentIdx === sortedChakras.length - 1 
          ? sortedChakras[0] 
          : sortedChakras[segmentIdx + 1]
        
        // Chakra color interpolation for snake head
        const headColor1 = d3.interpolateRgb(chakraA.color, chakraB.color)(segmentProgress)
        const headColor2 = d3.interpolateRgb(chakraB.color, chakraA.color)(segmentProgress)
        const brightHead1 = d3.rgb(headColor1).brighter(1.2).toString()
        const brightHead2 = d3.rgb(headColor2).brighter(1.2).toString()
        
        // Check if head is in pause zone
        let headPauseIntensity = 0
        chakraPauseZones.forEach(zone => {
          if (headIndex >= zone.start && headIndex <= zone.end) {
            const distFromCenter = Math.abs(headIndex - (zone.start + zone.end) / 2)
            headPauseIntensity = 1 - (distFromCenter / ((zone.end - zone.start) / 2))
          }
        })
        
        // Enhanced glow when near chakras
        const nearChakra = headPauseIntensity > 0.5
        const headOpacity = 0.95 + Math.sin(now * 5) * 0.05 + (nearChakra ? 0.3 : 0)
        const headSizeMultiplier = 1 + headPauseIntensity * 0.5 + Math.sin(now * 6) * 0.2
        
        // Simplified snake head - reduce aura layers for performance
        snakeLayer.append("circle")
          .attr("cx", headBaseX + headPerpX)
          .attr("cy", headBaseY + headPerpY)
          .attr("r", headSize * headSizeMultiplier)
          .attr("fill", headColor1)
          .attr("stroke", brightHead1)
          .attr("stroke-width", 2)
          .attr("opacity", headOpacity)
          .attr("filter", "url(#glow)")

        snakeLayer.append("circle")
          .attr("cx", headBaseX - headPerpX)
          .attr("cy", headBaseY - headPerpY)
          .attr("r", headSize * headSizeMultiplier)
          .attr("fill", headColor2)
          .attr("stroke", brightHead2)
          .attr("stroke-width", 2)
          .attr("opacity", headOpacity)
          .attr("filter", "url(#glow)")
      }

      // Render chakras with smooth transitions
      const chakraSelection = chakraLayer.selectAll<SVGGElement, DynamicChakra>("g.chakra")
        .data(currentChakras, d => d.id)

      // Enter: new chakras appear smoothly
      const chakraEnter = chakraSelection.enter().append("g").attr("class", "chakra")
        .attr("transform", d => `translate(${d.cx}, ${d.cy})`)
        .style("opacity", 0)
        
      chakraEnter.append("circle")
        .attr("r", 0)
        .attr("class", "chakra-core")
        .attr("fill", d => d.color)
        .attr("stroke", "#fff")
        .attr("stroke-width", 1.5)
        .transition()
        .duration(800)
        .ease(d3.easeElasticOut)
        .attr("r", 8)
          
      chakraEnter.append("circle")
        .attr("r", 0)
        .attr("class", "chakra-aura")
        .attr("fill", "none")
        .attr("stroke", d => d.color)
        .attr("stroke-width", 2)
        .transition()
        .duration(800)
        .ease(d3.easeElasticOut)
        .attr("r", 18)

      chakraEnter.append("text")
        .attr("dy", -25)
        .attr("text-anchor", "middle")
        .attr("fill", "white")
        .style("font-size", "10px")
        .style("opacity", 0)
        .text(d => d.name.split(" ")[0])
        .transition()
        .duration(800)
        .delay(400)
        .style("opacity", 0.7)

      // Fade in new chakras
      chakraEnter.transition()
        .duration(600)
        .ease(d3.easeCubicOut)
        .style("opacity", 1)

      // Update: set positions immediately (no movement, just fade in/out)
      chakraSelection
        .attr("transform", d => `translate(${d.cx}, ${d.cy})`)
        .style("opacity", 1)
          
      chakraSelection.select(".chakra-core")
        .transition()
        .duration(300)
        .attr("fill", d => d.health < 0.5 ? "#555" : d.color)
        .attr("stroke", "#fff")
        .attr("stroke-width", 1.5)
        .attr("r", d => 6 + Math.sin(now * 4 + (d.lat * 0.1)) * 2)

      chakraSelection.select(".chakra-aura")
        .transition()
        .duration(300)
        .attr("stroke", d => d.health < 0.5 ? "#ff0000" : d.color)
        .attr("stroke-dasharray", d => d.health < 0.5 ? "2,2" : "none")
        .attr("r", d => 15 + Math.sin(now * 2) * 5 * (1 - d.health + 0.2))

      // Exit: chakras fade out slowly and smoothly
      const chakraExit = chakraSelection.exit<DynamicChakra>()
      
      if (chakraExit.size() > 0) {
        // Fade out the entire group with slow, smooth transition
        chakraExit
          .transition()
          .duration(2000) // 2 seconds for slow fade
          .ease(d3.easeCubicInOut)
          .style("opacity", 0)
          .attr("transform", (d: DynamicChakra) => {
            // Scale down while fading for smooth exit
            return `translate(${d.cx}, ${d.cy}) scale(0.2)`
          })
          .on("end", function() {
            // Remove after transition completes
            d3.select(this).remove()
          })
        
        // Also fade out individual elements for smoother effect
        chakraExit.select(".chakra-core")
          .transition()
          .duration(2000)
          .ease(d3.easeCubicInOut)
          .attr("r", 0)
          .style("opacity", 0)
        
        chakraExit.select(".chakra-aura")
          .transition()
          .duration(2000)
          .ease(d3.easeCubicInOut)
          .attr("r", 0)
          .style("opacity", 0)
        
        chakraExit.select("text")
          .transition()
          .duration(1500)
          .ease(d3.easeCubicInOut)
          .style("opacity", 0)
      }

      requestRef.current = requestAnimationFrame(animate)
    }

    requestRef.current = requestAnimationFrame(animate)
    return () => {
      if (requestRef.current) {
        cancelAnimationFrame(requestRef.current)
      }
    }
  }, [mapPoints, attacks, width, height, calculateDynamicChakras])

  return (
    <div 
      ref={containerRef}
      className="w-full h-full flex flex-col items-center justify-center bg-black rounded-lg p-2 sm:p-4 relative overflow-hidden"
    >
      {isLoading && (
        <div className="absolute inset-0 flex items-center justify-center z-50 bg-black/80">
          <div className="text-white font-mono text-xs sm:text-sm">Loading planetary data...</div>
        </div>
      )}
      
      {/* CRT Overlay */}
      <div className="absolute inset-0 pointer-events-none z-10 bg-[linear-gradient(rgba(18,16,16,0)_50%,rgba(0,0,0,0.25)_50%),linear-gradient(90deg,rgba(255,0,0,0.06),rgba(0,255,0,0.02),rgba(0,0,255,0.06))] bg-[length:100%_2px,3px_100%] pointer-events-none"></div>
      
      <div className="absolute top-2 sm:top-6 left-0 right-0 text-center z-20 pointer-events-none px-2">
        <h2 className="text-lg sm:text-2xl md:text-3xl font-bold text-white mb-1 tracking-[0.1em] sm:tracking-[0.2em] uppercase">
          Bio-Digital Threat Sequence
        </h2>
        <p className="text-[10px] sm:text-xs text-gray-500 font-mono tracking-wider sm:tracking-widest">
          MONITORING LIVE NEURAL PATHWAYS
        </p>
      </div>

      <div className="w-full h-full relative bg-[#0a0a0a] flex items-center justify-center">
        <svg
          ref={svgRef}
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          className="max-w-full max-h-full"
          style={{ filter: "drop-shadow(0 0 10px rgba(120, 50, 255, 0.2))" }}
        />
      </div>
      
      <div className="absolute bottom-2 sm:bottom-8 left-2 sm:left-8 z-20 flex flex-col gap-1 sm:gap-2 font-mono text-[8px] sm:text-[10px] text-gray-500">
        <div>SEQUENCE: ACTIVE</div>
        <div>NODES: {attacks.length}</div>
        <div>SYNC: {attacks.length > 0 ? Math.floor((attacks.length / 20) * 100) : 0}%</div>
        <div className="hidden sm:block">MAP POINTS: {mapPoints.length}</div>
      </div>
    </div>
  )
}
