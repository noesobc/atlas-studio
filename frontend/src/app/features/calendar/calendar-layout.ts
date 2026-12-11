import { ID, ItineraryItem, minutesToTime, timeToMinutes } from '@atlas/domain';

export interface PositionedEvent {
  item: ItineraryItem;
  top: number;
  height: number;
  lane: number;
  lanes: number;
  /** Lanes it takes, from its own: it widens into the free lanes on its right. */
  span: number;
  conflict: boolean;
  /** Set for items spanning days: which piece of the journey this column shows. */
  part?: SegmentPart;
  /** A leg or a stop of a journey with stops: the journey it belongs to (clicks, editing and dragging act on it). */
  source?: ItineraryItem;
  /** A stop spent at the airport: drawn faint, but busy (it takes a lane). */
  layover?: boolean;
}

export type SegmentPart = 'departure' | 'through' | 'arrival';

/** Minutes shown in a given column for an item that spans several days. */
export interface DaySegment {
  start: number;
  end: number;
  part: SegmentPart;
}

/**
 * Lays out timed items of one day column: vertical position from the time and
 * side-by-side lanes for overlapping items. A plan widens into the lanes on its
 * right that nothing uses while it lasts, so a short overlap does not halve a
 * long plan for its whole length.
 */
export function layoutDay(
  items: ItineraryItem[],
  minHour: number,
  hourPx: number,
  conflictIds: Set<ID>,
  segments: ReadonlyMap<ID, DaySegment> = new Map(),
): PositionedEvent[] {
  const timed = items
    .filter((i) => i.startTime)
    .map((item) => {
      const seg = segments.get(item.id);
      if (seg) return { item, start: seg.start, end: Math.max(seg.start + 30, seg.end), part: seg.part };
      const start = timeToMinutes(item.startTime!);
      const end = Math.max(start + 30, item.endTime ? timeToMinutes(item.endTime) : start + 60);
      return { item, start, end, part: undefined as SegmentPart | undefined };
    })
    .sort((a, b) => a.start - b.start || b.end - a.end);

  const result: PositionedEvent[] = [];
  let cluster: { item: ItineraryItem; start: number; end: number; lane: number; part?: SegmentPart }[] = [];
  let clusterEnd = -1;

  const flush = () => {
    const lanes = Math.max(1, ...cluster.map((c) => c.lane + 1));
    for (const c of cluster) {
      let span = 1;
      while (c.lane + span < lanes && !cluster.some((o) => o.lane === c.lane + span && o.start < c.end && c.start < o.end)) span++;
      result.push({
        item: c.item,
        top: ((c.start - minHour * 60) / 60) * hourPx,
        height: Math.max(26, ((c.end - c.start) / 60) * hourPx - 3),
        lane: c.lane,
        lanes,
        span,
        conflict: conflictIds.has(c.item.id),
        part: c.part,
      });
    }
    cluster = [];
  };

  for (const t of timed) {
    if (t.start >= clusterEnd && cluster.length) flush();
    const laneEnds: number[] = [];
    for (const c of cluster) laneEnds[c.lane] = Math.max(laneEnds[c.lane] ?? 0, c.end);
    let lane = laneEnds.findIndex((end) => end <= t.start);
    if (lane < 0) lane = laneEnds.length;
    cluster.push({ ...t, lane });
    clusterEnd = Math.max(clusterEnd, t.end);
  }
  if (cluster.length) flush();
  return result;
}

/** Converts a vertical offset inside a day column to a time snapped to 15 minutes. */
export function offsetToTime(offsetY: number, minHour: number, hourPx: number): string {
  const minutes = minHour * 60 + (offsetY / hourPx) * 60;
  return minutesToTime(Math.round(minutes / 15) * 15);
}
