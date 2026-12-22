import {
  DISTRICT_LIST,
  PROFILE_STATUS,
  STAR_SCORES,
  StarKey,
  ZodiacKey,
} from '../constant/common.const';

export interface Comment {
  value: string;
  createDateAndTime: Date;
}

export interface ProfileDetail {
  updatedAt?: Date;
  createdAt?: Date;
  /**
   * The last real contact: a call or WhatsApp tap, a note or a status change (not a plain edit).
   * The "waiting longest" sort reads it. Server-set; legacy documents get it from a backfill.
   */
  lastContactedAt?: Date;
  /** `name` lower-cased, for name prefix search. Written with every name; never shown. */
  nameLower?: string;
  comments: Comment[];
  star: StarKey | null;
  starMatchScore: (typeof STAR_SCORES)[StarKey] | 0 | null;
  mobileNumber: string;
  zodiacSign: ZodiacKey | null;
  age: number | null;
  state: keyof typeof DISTRICT_LIST | null;
  name: string;
  profileStatusId: keyof typeof PROFILE_STATUS | null;
  matrimonyId: string;
  city: string | null;
  id?: number;
  sNo?: number;
  profileStatus?: (typeof PROFILE_STATUS)[keyof typeof PROFILE_STATUS];
  profileStatusColor?: string;
}
