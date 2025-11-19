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

export function DDoSWorldMap({ width = 1200, height = 600 }: DDoSWorldMapProps) {
  const svgRef = useRef<SVGSVGElement>(null)
  const [attacks, setAttacks] = useState<DDoSAttack[]>([])
  const [isClient, setIsClient] = useState(false)
  const [mapPoints, setMapPoints] = useState<MapPoint[]>([])
  const [isLoading, setIsLoading] = useState(true)
  
  // Animation refs
  const requestRef = useRef<number>(0)
  const timeRef = useRef<number>(0)
  const snakeProgressRef = useRef<number>(0)
  const dotsCacheRef = useRef<Map<string, { element: d3.Selection<SVGRectElement, MapPoint, null, undefined>; data: MapPoint }>>(new Map())
  const lastUpdateRef = useRef<number>(0)

  useEffect(() => {
    setIsClient(true)
  }, [])

  // Optimized Grid Point Generation with Chunked Processing
  useEffect(() => {
    if (!isClient) return

    setIsLoading(true)
    
    d3.json("https://cdn.jsdelivr.net/npm/world-atlas@2/countries-110m.json")
      .then((worldData: any) => {
        if (!worldData) {
          setIsLoading(false)
          return
        }

        const countries = feature(worldData, worldData.objects.countries as any)
        const projection = d3Geo.geoMercator()
          .scale(width / 6.5)
          .translate([width / 2, height / 2])
          .center([0, 20])

        const points: MapPoint[] = []
        const step = 6 // Slightly larger step for better performance
        const chunkSize = 30 // Process 30 rows at a time
        
        let currentY = 0
        
        const processChunk = () => {
          const endY = Math.min(currentY + chunkSize, height)
          
          for (let y = currentY; y < endY; y += step) {
            for (let x = 0; x <= width; x += step) {
              const inverted = projection.invert?.([x, y])
              if (inverted && d3Geo.geoContains(countries, inverted)) {
                points.push({ x, y, r: 1.5 })
              }
            }
          }
          
          currentY = endY
          
          if (currentY < height) {
            // Use requestIdleCallback if available, otherwise setTimeout
            if (typeof requestIdleCallback !== 'undefined') {
              requestIdleCallback(processChunk, { timeout: 16 })
            } else {
              setTimeout(processChunk, 0)
            }
          } else {
            setMapPoints(points)
            setIsLoading(false)
          }
        }
        
        processChunk()
      })
      .catch(() => setIsLoading(false))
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
        const [cx, cy] = projection([avgLng, avgLat]) || [width/2, height/2]
        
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
  }, [])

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

    if (backgroundLayer.empty()) {
      backgroundLayer = svg.append("g").attr("class", "background-layer")
      pulseLayer = svg.append("g").attr("class", "pulse-layer")
      snakeLayer = svg.append("g").attr("class", "snake-layer")
      chakraLayer = svg.append("g").attr("class", "chakra-layer")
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
      
      // Throttle updates to ~60fps
      if (now - lastUpdateRef.current < 0.016) {
        requestRef.current = requestAnimationFrame(animate)
        return
      }
      lastUpdateRef.current = now
      
      snakeProgressRef.current = (snakeProgressRef.current + 0.002) % 1

      // Calculate chakras
      const currentChakras = calculateDynamicChakras(attacks, projection)

      // Grow and shine effect for chakras (replaces shockwaves)
      // Each chakra grows and shines with pulsing energy
      pulseLayer.selectAll("*").remove()
      
      currentChakras.forEach((chakra, chakraIndex) => {
        const pulsePhase = (now * 2 + chakraIndex * 0.5) % (Math.PI * 2)
        const growFactor = (Math.sin(pulsePhase) + 1) / 2 // 0 to 1
        const shineIntensity = Math.sin(pulsePhase * 2) * 0.5 + 0.5 // 0 to 1
        
        // Base size that grows
        const baseSize = 8
        const maxSize = 25
        const currentSize = baseSize + (maxSize - baseSize) * growFactor
        
        // Outer glow ring
        const glowSize = currentSize * 1.8
        const glowOpacity = shineIntensity * 0.4
        
        pulseLayer.append("circle")
          .attr("cx", chakra.cx)
          .attr("cy", chakra.cy)
          .attr("r", glowSize)
          .attr("fill", chakra.color)
          .attr("opacity", glowOpacity)
          .attr("filter", "url(#glow)")
          .attr("class", "chakra-glow")
        
        // Inner shine core
        const coreSize = currentSize * 0.6
        const coreOpacity = 0.7 + shineIntensity * 0.3
        
        pulseLayer.append("circle")
          .attr("cx", chakra.cx)
          .attr("cy", chakra.cy)
          .attr("r", coreSize)
          .attr("fill", chakra.color)
          .attr("opacity", coreOpacity)
          .attr("filter", "url(#glow)")
          .attr("class", "chakra-shine")
        
        // Energy particles around chakra
        for (let i = 0; i < 8; i++) {
          const angle = (i / 8) * Math.PI * 2 + pulsePhase
          const distance = currentSize * 1.3
          const particleX = chakra.cx + Math.cos(angle) * distance
          const particleY = chakra.cy + Math.sin(angle) * distance
          const particleSize = 2 + Math.sin(pulsePhase * 3 + i) * 1
          
          pulseLayer.append("circle")
            .attr("cx", particleX)
            .attr("cy", particleY)
            .attr("r", particleSize)
            .attr("fill", chakra.color)
            .attr("opacity", shineIntensity * 0.6)
            .attr("filter", "url(#glow)")
            .attr("class", "chakra-particle")
        }
      })

      // Update dots based on chakra proximity (cyberpunk colors)
      if (currentChakras.length > 0 && dotsCacheRef.current.size > 0) {
        const cyberpunkColors = ["#00ff9f", "#00b8ff", "#001eff", "#bd00ff", "#d600ff"]
        const totalIntensity = attacks.reduce((acc, curr) => acc + curr.intensity, 0)
        const sicknessLevel = Math.min(totalIntensity / 500, 1)
        const checkRadius = 80 // Chakra influence radius

        dotsCacheRef.current.forEach(({ element, data }) => {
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
      defs.selectAll("[id^='psychedelicGradient']").remove()

      // Psychedelic color generator - cycles through spectrum with saturation
      const getPsychedelicColor = (hueOffset: number, time: number, saturation: number = 1, lightness: number = 0.5): string => {
        const hue = ((time * 60 + hueOffset) % 360) / 360
        return d3.hsl(hue, saturation, lightness).toString()
      }

      // Get psychedelic gradient colors
      const getPsychedelicGradient = (offset: number, time: number, steps: number = 7): string[] => {
        const colors: string[] = []
        for (let i = 0; i < steps; i++) {
          const hue = ((time * 60 + offset + (i * 360 / steps)) % 360) / 360
          colors.push(d3.hsl(hue, 1, 0.6).toString())
        }
        return colors
      }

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

      // Render pulsing energy connection lines between ALL chakras
      const connectionLayer = svg.select<SVGGElement>(".connection-layer")
      if (connectionLayer.empty()) {
        svg.append("g").attr("class", "connection-layer")
      }
      
      connectionLayer.selectAll("*").remove()
      
      // Create connections between all chakra pairs
      currentChakras.forEach((chakraA, i) => {
        currentChakras.forEach((chakraB, j) => {
          if (i >= j) return // Avoid duplicates and self-connections
          
          const pulsePhase = (now * 1.5 + (i + j) * 0.3) % (Math.PI * 2)
          const pulseOpacity = (Math.sin(pulsePhase) + 1) / 2 * 0.4 + 0.2
          const pulseWidth = 1 + Math.sin(pulsePhase * 2) * 0.5
          
          // Create gradient for connection line
          const connectionGradientId = `connectionGradient-${i}-${j}`
          const connGradient = defs.append("linearGradient")
            .attr("id", connectionGradientId)
            .attr("gradientUnits", "userSpaceOnUse")
            .attr("x1", chakraA.cx)
            .attr("y1", chakraA.cy)
            .attr("x2", chakraB.cx)
            .attr("y2", chakraB.cy)
          
          // Psychedelic color interpolation with spectrum cycling
          const psychedelicColors = getPsychedelicGradient((i + j) * 40 + now * 50, now, 7)
          const midColor = d3.interpolateRgb(chakraA.color, chakraB.color)(0.5)
          const trippyOverlay = d3.interpolateRgb(
            d3.rgb(chakraA.color).brighter(2).toString(),
            d3.rgb(chakraB.color).brighter(2).toString()
          )(Math.sin(now * 4) * 0.5 + 0.5)
          
          // Blend chakra colors with psychedelic spectrum
          psychedelicColors.forEach((psyColor, idx) => {
            const offset = (idx / (psychedelicColors.length - 1)) * 100
            const blendFactor = Math.sin(now * 3 + idx) * 0.3 + 0.7
            const blendedColor = idx === 0 ? d3.interpolateRgb(chakraA.color, psyColor)(blendFactor) :
                                 idx === psychedelicColors.length - 1 ? d3.interpolateRgb(chakraB.color, psyColor)(blendFactor) :
                                 d3.interpolateRgb(midColor, psyColor)(blendFactor)
            connGradient.append("stop")
              .attr("offset", `${offset}%`)
              .attr("stop-color", blendedColor)
          })
          
          // Main connection line with intense glow
          connectionLayer.append("line")
            .attr("x1", chakraA.cx)
            .attr("y1", chakraA.cy)
            .attr("x2", chakraB.cx)
            .attr("y2", chakraB.cy)
            .attr("stroke", `url(#${connectionGradientId})`)
            .attr("stroke-width", pulseWidth * 1.5)
            .attr("opacity", pulseOpacity * 1.2)
            .attr("filter", "url(#psychedelicGlow)")
            .attr("class", "energy-connection")
          
          // Psychedelic overlay line 1 - spectrum cycling
          connectionLayer.append("line")
            .attr("x1", chakraA.cx)
            .attr("y1", chakraA.cy)
            .attr("x2", chakraB.cx)
            .attr("y2", chakraB.cy)
            .attr("stroke", getPsychedelicColor((i + j) * 30 + now * 60, now))
            .attr("stroke-width", pulseWidth * 0.6)
            .attr("opacity", pulseOpacity * 0.8)
            .attr("stroke-dasharray", `${5 + Math.sin(now * 2) * 3},${5 + Math.cos(now * 2) * 3}`)
            .attr("filter", "url(#psychedelicGlow)")
            .attr("class", "psychedelic-overlay")
          
          // Psychedelic overlay line 2 - chaotic phase shift
          connectionLayer.append("line")
            .attr("x1", chakraA.cx)
            .attr("y1", chakraA.cy)
            .attr("x2", chakraB.cx)
            .attr("y2", chakraB.cy)
            .attr("stroke", getPsychedelicColor((i + j) * 30 + now * 60 + 180, now))
            .attr("stroke-width", pulseWidth * 0.4)
            .attr("opacity", pulseOpacity * 0.6)
            .attr("stroke-dasharray", `${3 + Math.sin(now * 3) * 2},${3 + Math.cos(now * 3) * 2}`)
            .attr("filter", "url(#glow)")
            .attr("class", "psychedelic-overlay-2")
          
          // Trippy overlay line 3 - pulsing aura
          connectionLayer.append("line")
            .attr("x1", chakraA.cx)
            .attr("y1", chakraA.cy)
            .attr("x2", chakraB.cx)
            .attr("y2", chakraB.cy)
            .attr("stroke", trippyOverlay)
            .attr("stroke-width", pulseWidth * 0.2)
            .attr("opacity", (pulseOpacity * 0.4) * (0.5 + Math.sin(now * 5) * 0.5))
            .attr("stroke-dasharray", "2,8")
            .attr("filter", "url(#glow)")
            .attr("class", "psychedelic-overlay-3")
        })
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

        // Create psychedelic trippy gradient with spectrum cycling
        const gradientId1 = `segmentGradient1-${segIdx}`
        const gradientId2 = `segmentGradient2-${segIdx}`
        const psychedelicGradientId1 = `psychedelicGradient1-${segIdx}`
        const psychedelicGradientId2 = `psychedelicGradient2-${segIdx}`
        
        const segStart1 = segmentStrand1[0]
        const segEnd1 = segmentStrand1[segmentStrand1.length - 1]
        
        // Main gradient blending chakra colors with psychedelic spectrum
        const g1 = defs.append("linearGradient")
          .attr("id", gradientId1)
          .attr("gradientUnits", "userSpaceOnUse")
          .attr("x1", segStart1[0])
          .attr("y1", segStart1[1])
          .attr("x2", segEnd1[0])
          .attr("y2", segEnd1[1])
        
        const psychedelicColors1 = getPsychedelicGradient(segIdx * 50 + now * 30, now, 7)
        const chakraBlend1 = d3.interpolateRgb(chakraA.color, chakraB.color)(0.5)
        
        psychedelicColors1.forEach((psyColor, idx) => {
          const offset = (idx / (psychedelicColors1.length - 1)) * 100
          const blendFactor = Math.sin(now * 2 + idx * 0.5) * 0.4 + 0.6
          const blendedColor = idx === 0 ? d3.interpolateRgb(chakraA.color, psyColor)(blendFactor) :
                               idx === psychedelicColors1.length - 1 ? d3.interpolateRgb(chakraB.color, psyColor)(blendFactor) :
                               d3.interpolateRgb(chakraBlend1, psyColor)(blendFactor)
          g1.append("stop")
            .attr("offset", `${offset}%`)
            .attr("stop-color", blendedColor)
        })

        // Pure psychedelic gradient for overlay
        const pg1 = defs.append("linearGradient")
          .attr("id", psychedelicGradientId1)
          .attr("gradientUnits", "userSpaceOnUse")
          .attr("x1", segStart1[0])
          .attr("y1", segStart1[1])
          .attr("x2", segEnd1[0])
          .attr("y2", segEnd1[1])
        
        psychedelicColors1.forEach((color, idx) => {
          pg1.append("stop")
            .attr("offset", `${(idx / (psychedelicColors1.length - 1)) * 100}%`)
            .attr("stop-color", color)
        })

        const segStart2 = segmentStrand2[0]
        const segEnd2 = segmentStrand2[segmentStrand2.length - 1]
        
        // Main gradient for strand 2
        const g2 = defs.append("linearGradient")
          .attr("id", gradientId2)
          .attr("gradientUnits", "userSpaceOnUse")
          .attr("x1", segStart2[0])
          .attr("y1", segStart2[1])
          .attr("x2", segEnd2[0])
          .attr("y2", segEnd2[1])
        
        const psychedelicColors2 = getPsychedelicGradient(segIdx * 50 + now * 30 + 180, now, 7)
        const chakraBlend2 = d3.interpolateRgb(chakraA.color, chakraB.color)(0.5)
        
        psychedelicColors2.forEach((psyColor, idx) => {
          const offset = (idx / (psychedelicColors2.length - 1)) * 100
          const blendFactor = Math.sin(now * 2 + idx * 0.5) * 0.4 + 0.6
          const blendedColor = idx === 0 ? d3.interpolateRgb(chakraA.color, psyColor)(blendFactor) :
                               idx === psychedelicColors2.length - 1 ? d3.interpolateRgb(chakraB.color, psyColor)(blendFactor) :
                               d3.interpolateRgb(chakraBlend2, psyColor)(blendFactor)
          g2.append("stop")
            .attr("offset", `${offset}%`)
            .attr("stop-color", blendedColor)
        })

        // Pure psychedelic gradient for overlay strand 2
        const pg2 = defs.append("linearGradient")
          .attr("id", psychedelicGradientId2)
          .attr("gradientUnits", "userSpaceOnUse")
          .attr("x1", segStart2[0])
          .attr("y1", segStart2[1])
          .attr("x2", segEnd2[0])
          .attr("y2", segEnd2[1])
        
        psychedelicColors2.forEach((color, idx) => {
          pg2.append("stop")
            .attr("offset", `${(idx / (psychedelicColors2.length - 1)) * 100}%`)
            .attr("stop-color", color)
        })

        // Render segment strand 1 with psychedelic glow - main path
        snakeLayer.append("path")
          .attr("d", strandLine(segmentStrand1) || "")
          .attr("fill", "none")
          .attr("stroke", `url(#${gradientId1})`)
          .attr("stroke-width", 3.5)
          .attr("stroke-linecap", "round")
          .attr("class", `snake-segment-${segIdx}`)
          .attr("filter", "url(#psychedelicGlow)")

        // Psychedelic overlay layer 1 - pure spectrum
        snakeLayer.append("path")
          .attr("d", strandLine(segmentStrand1) || "")
          .attr("fill", "none")
          .attr("stroke", `url(#${psychedelicGradientId1})`)
          .attr("stroke-width", 2.5)
          .attr("stroke-linecap", "round")
          .attr("opacity", 0.85)
          .attr("filter", "url(#psychedelicGlow)")

        // Psychedelic overlay layer 2 (thinner, more transparent)
        snakeLayer.append("path")
          .attr("d", strandLine(segmentStrand1) || "")
          .attr("fill", "none")
          .attr("stroke", getPsychedelicColor(segIdx * 50 + now * 40, now))
          .attr("stroke-width", 1.5)
          .attr("stroke-linecap", "round")
          .attr("opacity", 0.6)
          .attr("stroke-dasharray", "4,4")
          .attr("filter", "url(#glow)")

        // Render segment strand 2 with psychedelic glow - main path
        snakeLayer.append("path")
          .attr("d", strandLine(segmentStrand2) || "")
          .attr("fill", "none")
          .attr("stroke", `url(#${gradientId2})`)
          .attr("stroke-width", 3.5)
          .attr("stroke-linecap", "round")
          .attr("class", `snake-segment-${segIdx}`)
          .attr("filter", "url(#psychedelicGlow)")

        // Psychedelic overlay layer 1 for strand 2
        snakeLayer.append("path")
          .attr("d", strandLine(segmentStrand2) || "")
          .attr("fill", "none")
          .attr("stroke", `url(#${psychedelicGradientId2})`)
          .attr("stroke-width", 2.5)
          .attr("stroke-linecap", "round")
          .attr("opacity", 0.85)
          .attr("filter", "url(#psychedelicGlow)")

        // Psychedelic overlay layer 2 for strand 2
        snakeLayer.append("path")
          .attr("d", strandLine(segmentStrand2) || "")
          .attr("fill", "none")
          .attr("stroke", getPsychedelicColor(segIdx * 50 + now * 40 + 180, now))
          .attr("stroke-width", 1.5)
          .attr("stroke-linecap", "round")
          .attr("opacity", 0.6)
          .attr("stroke-dasharray", "4,4")
          .attr("filter", "url(#glow)")
      }

      // Cross-links with dynamic kundalini energy - color based on segment
      snakePoints.forEach((pt, i) => {
        if (i % 8 === 0) {
          const p1 = strand1Data[i]
          const p2 = strand2Data[i]
          if (!p1 || !p2) return
          
          // Determine which segment this point belongs to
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
          
          const progress = i / snakePoints.length
          const frequencyVariation = 1 + Math.sin(progress * Math.PI * 3 + now * 1.5) * 0.3
          const frequency = baseFrequency * frequencyVariation
          const opacity = (Math.sin(pt.index * frequency - now * speed) + 1) / 2
          
          // Variable thickness based on energy
          const energyPulse = 1 + Math.sin(progress * Math.PI * 6 + now * 2) * 0.3
          const lineWidth = 1 * energyPulse
          
          // Psychedelic color interpolation for cross-link
          const segmentStart = sortedIndices[segmentIdx]
          const segmentEnd = segmentIdx === sortedIndices.length - 1 
            ? snakePoints.length - 1 
            : sortedIndices[segmentIdx + 1]
          const segmentProgress = segmentEnd > segmentStart 
            ? (i - segmentStart) / (segmentEnd - segmentStart) 
            : 0
          const linkColor = d3.interpolateRgb(chakraA.color, chakraB.color)(segmentProgress)
          const psychedelicLink = getPsychedelicColor(i * 3 + segmentIdx * 40 + now * 50, now)
          const trippyLinkColor = d3.interpolateRgb(linkColor, psychedelicLink)(0.8)
          
          // Main psychedelic cross-link
          snakeLayer.append("line")
            .attr("x1", p1[0])
            .attr("y1", p1[1])
            .attr("x2", p2[0])
            .attr("y2", p2[1])
            .attr("stroke", trippyLinkColor.toString())
            .attr("stroke-width", lineWidth * 1.5)
            .attr("opacity", opacity * 0.8)
            .attr("filter", "url(#psychedelicGlow)")
          
          // Psychedelic overlay cross-link
          snakeLayer.append("line")
            .attr("x1", p1[0])
            .attr("y1", p1[1])
            .attr("x2", p2[0])
            .attr("y2", p2[1])
            .attr("stroke", psychedelicLink)
            .attr("stroke-width", lineWidth * 0.5)
            .attr("opacity", opacity * 0.5)
            .attr("filter", "url(#glow)")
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
        
        // Psychedelic color interpolation for snake head
        const headColor1 = d3.interpolateRgb(chakraA.color, chakraB.color)(segmentProgress)
        const psychedelicHead1 = getPsychedelicColor(headIndex * 4 + now * 60, now)
        const trippyHead1 = d3.interpolateRgb(headColor1, psychedelicHead1)(0.8)
        const headColor2 = d3.interpolateRgb(chakraA.color, chakraB.color)(segmentProgress)
        const psychedelicHead2 = getPsychedelicColor(headIndex * 4 + now * 60 + 180, now)
        const trippyHead2 = d3.interpolateRgb(headColor2, psychedelicHead2)(0.8)
        
        // Check if head is in pause zone
        let headPauseIntensity = 0
        chakraPauseZones.forEach(zone => {
          if (headIndex >= zone.start && headIndex <= zone.end) {
            const distFromCenter = Math.abs(headIndex - (zone.start + zone.end) / 2)
            headPauseIntensity = 1 - (distFromCenter / ((zone.end - zone.start) / 2))
          }
        })
        
        // Enhanced psychedelic glow when near chakras
        const nearChakra = headPauseIntensity > 0.5
        const glowFilter = nearChakra ? "url(#ultraGlow)" : "url(#psychedelicGlow)"
        const headOpacity = 0.95 + Math.sin(now * 5) * 0.05 + (nearChakra ? 0.3 : 0)
        const headSizeMultiplier = 1 + headPauseIntensity * 0.5 + Math.sin(now * 6) * 0.2
        
        // Main head circles with psychedelic colors
        snakeLayer.append("circle")
          .attr("cx", headBaseX + headPerpX)
          .attr("cy", headBaseY + headPerpY)
          .attr("r", headSize * headSizeMultiplier)
          .attr("fill", trippyHead1.toString())
          .attr("stroke", psychedelicHead1)
          .attr("stroke-width", 2 + Math.sin(now * 4) * 1)
          .attr("opacity", headOpacity)
          .attr("filter", glowFilter)

        snakeLayer.append("circle")
          .attr("cx", headBaseX - headPerpX)
          .attr("cy", headBaseY - headPerpY)
          .attr("r", headSize * headSizeMultiplier)
          .attr("fill", trippyHead2.toString())
          .attr("stroke", psychedelicHead2)
          .attr("stroke-width", 2 + Math.sin(now * 4) * 1)
          .attr("opacity", headOpacity)
          .attr("filter", glowFilter)
        
        // Psychedelic aura around head
        snakeLayer.append("circle")
          .attr("cx", headBaseX + headPerpX)
          .attr("cy", headBaseY + headPerpY)
          .attr("r", headSize * headSizeMultiplier * 1.8)
          .attr("fill", "none")
          .attr("stroke", getPsychedelicColor(headIndex * 6 + now * 80, now))
          .attr("stroke-width", 1.5)
          .attr("opacity", 0.4 + Math.sin(now * 6) * 0.3)
          .attr("filter", "url(#psychedelicGlow)")
        
        snakeLayer.append("circle")
          .attr("cx", headBaseX - headPerpX)
          .attr("cy", headBaseY - headPerpY)
          .attr("r", headSize * headSizeMultiplier * 1.8)
          .attr("fill", "none")
          .attr("stroke", getPsychedelicColor(headIndex * 6 + now * 80 + 180, now))
          .attr("stroke-width", 1.5)
          .attr("opacity", 0.4 + Math.sin(now * 6) * 0.3)
          .attr("filter", "url(#psychedelicGlow)")
        
        // Additional psychedelic aura layers
        for (let auraLayer = 0; auraLayer < 2; auraLayer++) {
          const auraSize = headSize * headSizeMultiplier * (2.2 + auraLayer * 0.4)
          const auraOpacity = 0.2 - auraLayer * 0.1
          const auraHueOffset = headIndex * 6 + now * 80 + auraLayer * 120
          
          snakeLayer.append("circle")
            .attr("cx", headBaseX + headPerpX)
            .attr("cy", headBaseY + headPerpY)
            .attr("r", auraSize)
            .attr("fill", "none")
            .attr("stroke", getPsychedelicColor(auraHueOffset, now))
            .attr("stroke-width", 1)
            .attr("opacity", auraOpacity + Math.sin(now * 6 + auraLayer) * 0.1)
            .attr("stroke-dasharray", "3,3")
            .attr("filter", "url(#glow)")
          
          snakeLayer.append("circle")
            .attr("cx", headBaseX - headPerpX)
            .attr("cy", headBaseY - headPerpY)
            .attr("r", auraSize)
            .attr("fill", "none")
            .attr("stroke", getPsychedelicColor(auraHueOffset + 180, now))
            .attr("stroke-width", 1)
            .attr("opacity", auraOpacity + Math.sin(now * 6 + auraLayer) * 0.1)
            .attr("stroke-dasharray", "3,3")
            .attr("filter", "url(#glow)")
        }
      }

      // Render chakras
      const chakraSelection = chakraLayer.selectAll<SVGGElement, DynamicChakra>("g.chakra")
        .data(currentChakras, d => d.id)

      const chakraEnter = chakraSelection.enter().append("g").attr("class", "chakra")
      
      chakraEnter.append("circle")
        .attr("r", 0)
        .attr("class", "chakra-core")
        .transition().duration(500).attr("r", 8)
         
      chakraEnter.append("circle")
        .attr("r", 0)
        .attr("class", "chakra-aura")
        .attr("fill", "none")
        .attr("stroke-width", 2)
        .transition().duration(500).attr("r", 18)

      chakraEnter.append("text")
        .attr("dy", -25)
        .attr("text-anchor", "middle")
        .attr("fill", "white")
        .style("font-size", "10px")
        .style("opacity", 0.7)
        .text(d => d.name.split(" ")[0])

      chakraSelection.merge(chakraEnter)
        .transition()
        .duration(1500)
        .ease(d3.easeCubicOut)
        .attr("transform", d => `translate(${d.cx}, ${d.cy})`)
         
      chakraSelection.select(".chakra-core")
        .attr("fill", d => d.health < 0.5 ? "#555" : d.color)
        .attr("stroke", "#fff")
        .attr("stroke-width", 1.5)
        .attr("r", d => 6 + Math.sin(now * 4 + (d.lat * 0.1)) * 2)

      chakraSelection.select(".chakra-aura")
        .attr("stroke", d => d.health < 0.5 ? "#ff0000" : d.color)
        .attr("stroke-dasharray", d => d.health < 0.5 ? "2,2" : "none")
        .attr("r", d => 15 + Math.sin(now * 2) * 5 * (1 - d.health + 0.2))

      chakraSelection.exit().remove()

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
    <div className="w-full h-full flex flex-col items-center justify-center bg-black rounded-lg p-4 relative overflow-hidden">
      {isLoading && (
        <div className="absolute inset-0 flex items-center justify-center z-50 bg-black/80">
          <div className="text-white font-mono text-sm">Loading planetary data...</div>
        </div>
      )}
      
      {/* CRT Overlay */}
      <div className="absolute inset-0 pointer-events-none z-10 bg-[linear-gradient(rgba(18,16,16,0)_50%,rgba(0,0,0,0.25)_50%),linear-gradient(90deg,rgba(255,0,0,0.06),rgba(0,255,0,0.02),rgba(0,0,255,0.06))] bg-[length:100%_2px,3px_100%] pointer-events-none"></div>
      
      <div className="absolute top-6 left-0 right-0 text-center z-20 pointer-events-none">
        <h2 className="text-3xl font-bold text-white mb-1 tracking-[0.2em] uppercase">
          Bio-Digital Threat Sequence
        </h2>
        <p className="text-xs text-gray-500 font-mono tracking-widest">
          MONITORING LIVE NEURAL PATHWAYS
        </p>
      </div>

      <div className="w-full h-full relative bg-[#0a0a0a]">
        <svg
          ref={svgRef}
          width="100%"
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          style={{ filter: "drop-shadow(0 0 10px rgba(120, 50, 255, 0.2))" }}
        />
      </div>
      
      <div className="absolute bottom-8 left-8 z-20 flex flex-col gap-2 font-mono text-[10px] text-gray-500">
        <div>SEQUENCE: ACTIVE</div>
        <div>NODES: {attacks.length}</div>
        <div>SYNC: {attacks.length > 0 ? Math.floor((attacks.length / 20) * 100) : 0}%</div>
        <div>MAP POINTS: {mapPoints.length}</div>
      </div>
    </div>
  )
}
