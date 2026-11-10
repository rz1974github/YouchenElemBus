import { useEffect, useMemo, useState } from 'react'
import { appSettings, getTripStops } from '../lib/appSettings'
import { compareBoarding, computeBusY, isVisible } from '../lib/busProjection'
import { fetchEtaRows, fetchStopOfRoute, type TdxEtaRow } from '../lib/tdxClient'
import { buildTripIndex, rowsToVehicles } from '../lib/vehicles'
import type { BusLane, Trip, Vehicle } from '../types'

const TOP = 101
const GAP = 107

// 畫面上松山車站固定在最下方、玉成國小固定在最上方
function createStationY(count: number, trip: Trip): number[] {
  const bottom = TOP + (count - 1) * GAP
  return Array.from({ length: count }, (_, idx) => (trip === 'toWork' ? bottom - idx * GAP : TOP + idx * GAP))
}

async function fetchVehicles(): Promise<{ rows: TdxEtaRow[]; vehicles: Vehicle[] }> {
  const [routes, rows] = await Promise.all([fetchStopOfRoute(), fetchEtaRows()])
  return { rows, vehicles: rowsToVehicles(rows, buildTripIndex(routes)) }
}

export function useRealtimeBuses(trip: Trip, enabled = true) {
  const stationNames = useMemo(() => getTripStops(trip), [trip])
  const stationY = useMemo(() => createStationY(stationNames.length, trip), [stationNames, trip])

  const [rawRows, setRawRows] = useState<TdxEtaRow[]>([])
  const [vehicles, setVehicles] = useState<Vehicle[]>([])
  const [loading, setLoading] = useState(true)
  const [paused, setPaused] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null)

  const pull = () =>
    fetchVehicles()
      .then(({ rows, vehicles: next }) => {
        setRawRows(rows)
        setVehicles(next)
        setUpdatedAt(new Date())
        setError(null)
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : '讀取即時資料失敗')
      })
      .finally(() => {
        setLoading(false)
      })

  useEffect(() => {
    if (!enabled) {
      return
    }

    void pull()

    if (paused) {
      return
    }

    const timer = window.setInterval(() => {
      void pull()
    }, appSettings.pollingIntervalSeconds * 1000)

    return () => {
      window.clearInterval(timer)
    }
  }, [enabled, paused])

  // 每次更新都依 compareBoarding 重排車道
  const lanes: BusLane[] = useMemo(
    () =>
      vehicles
        .filter((v) => isVisible(v, trip))
        .sort(compareBoarding(trip))
        .map((v, laneIndex) => ({
          ...v,
          busY: computeBusY(v.etas, stationY)!,
          laneIndex,
        })),
    [trip, vehicles, stationY],
  )

  const refetch = async () => {
    setLoading(true)
    await pull()
  }

  const togglePause = () => {
    setPaused((prev) => !prev)
  }

  return {
    lanes,
    rawRows,
    stationNames,
    stationY,
    loading,
    error,
    updatedAt,
    paused,
    togglePause,
    refetch,
  }
}
