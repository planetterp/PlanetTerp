// Semesters are stored as "YYYYMM" strings where
// MM is 01 (spring), 05 (summer), 08 (fall), or 12 (winter).

export const SEASONS = { spring: 1, summer: 5, fall: 8, winter: 12 } as const;
type Season = keyof typeof SEASONS;
const SEASONS_REVERSE: Record<number, Season> = { 1: "spring", 5: "summer", 8: "fall", 12: "winter" };

export class Semester {
  readonly year: number;
  readonly seasonNumber: number;
  readonly season: Season;

  constructor(semester: string | number) {
    const s = String(semester);
    this.year = Number(s.slice(0, 4));
    this.seasonNumber = Number(s.slice(4, 6));
    const season = SEASONS_REVERSE[this.seasonNumber];
    if (!season || !Number.isInteger(this.year) || s.length !== 6) {
      throw new Error(`Invalid semester: ${semester}`);
    }
    this.season = season;
  }

  static tryParse(semester: string | number | null | undefined): Semester | null {
    if (semester == null || semester === "") return null;
    try {
      return new Semester(semester);
    } catch {
      return null;
    }
  }

  /** TODO (inherited): more accurate measure */
  get recent(): boolean {
    return new Date().getFullYear() - this.year <= 1;
  }

  static fromName(name: string): Semester {
    const [season, year] = name.split(" ");
    const number = SEASONS[season.toLowerCase() as Season];
    return new Semester(`${year}${String(number).padStart(2, "0")}`);
  }

  static current(): Semester {
    const now = new Date();
    const month = now.getMonth() + 1;
    let year = now.getFullYear();
    let semester = "01";
    if (3 <= month && month <= 9) semester = "08";
    if (month > 9) {
      semester = "01";
      year += 1;
    }
    return new Semester(`${year}${semester}`);
  }

  name({ yearFirst = false, short = false } = {}): string {
    // Winter starting January 2021 is stored as 202012, so display the next year.
    const year = this.seasonNumber === SEASONS.winter ? this.year + 1 : this.year;
    let season = this.season[0].toUpperCase() + this.season.slice(1);
    if (short) season = season[0];
    return yearFirst ? `${year} ${season}` : `${season} ${year}`;
  }

  number(): number {
    return Number(this.toString());
  }

  toString(): string {
    return `${this.year}${String(this.seasonNumber).padStart(2, "0")}`;
  }

  equals(other: Semester): boolean {
    return this.number() === other.number();
  }
}

/** Earliest semester whose grades count as "recent". */
export const RECENT_GRADE_SEMESTER = "201201";

/** Pass/fail semesters, excluded from grade data by default. */
export const PF_SEMESTERS = ["202001", "202101"];
