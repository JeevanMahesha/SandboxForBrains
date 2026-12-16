import {
  ErrorHandler,
  Service,
  computed,
  WritableSignal,
  inject,
  resource,
  signal,
  untracked,
  effect,
} from '@angular/core';
import { BrnDialogState } from '@spartan-ng/brain/dialog';
import type {
  DocumentData,
  DocumentSnapshot,
  OrderByDirection,
  Query,
  QueryDocumentSnapshot,
} from 'firebase/firestore/lite';
import {
  ACTIVE_STATUSES,
  PROFILE_STATUS,
  PROFILE_STATUS_STYLES,
  ProfileStatusKey,
} from '../constant/common.const';
import type { FirestoreHandle } from '../firebase/firestore';
import { FIRESTORE } from '../firebase/provide-firebase';
import { Comment, ProfileDetail } from '../models/profile.model';
import { SortOption, ToolbarAction } from '../models/toolbar.model';
import { toCanonicalMobileNumber } from '../utils/mobile-number.util';
import { toNameSearchKey } from '../utils/name-search.util';
import { AuthService } from './auth.service';

/** `counting`: undo still possible; `deleting`: the request is in flight; `collapsing`: it worked. */
export type PendingDeletePhase = 'counting' | 'deleting' | 'collapsing';

/** What a list card needs to show a delete that is waiting for its undo window to end. */
export interface PendingDeleteState {
  /** `Date.now()` when the real delete starts. */
  endsAt: number;
  phase: PendingDeletePhase;
}

/** The existing profile that already uses a Matrimony ID or mobile number. */
export interface DuplicateOwner {
  name: string;
  matrimonyId: string;
}

/** Profiles per status, plus the two groups the status chips show. */
export type StatusCounts = Record<ProfileStatusKey | 'ACTIVE' | 'ALL', number>;

@Service()
export class ProfilesService {
  private authService = inject(AuthService);
  /** Loads Firestore on first use (a separate chunk, so `/login` never downloads it). */
  private loadFirestore = inject(FIRESTORE);
  private errorHandler = inject(ErrorHandler);

  /**
   * The home screen: Active profiles (everything except Accepted and Rejected), the people waiting
   * longest since the last contact first, no search or star match (mockups/ux-decisions.md, 4-6).
   */
  static readonly DEFAULT_FILTER_OPTIONS: SortOption = {
    sortOrder: 'waiting',
    searchQuery: '',
    profileStatus: 'ACTIVE',
    starMatchScore: null,
  };

  /** Rows loaded at first, and added by each "Show more". */
  static readonly PAGE_SIZE = 12;

  public readonly filterOptions: WritableSignal<SortOption> = signal({
    ...ProfilesService.DEFAULT_FILTER_OPTIONS,
  });

  /** True when the sort order, search text, status or star match differ from the defaults. */
  readonly filterHasValue = computed(() => {
    const { sortOrder, searchQuery, profileStatus, starMatchScore } = this.filterOptions();
    const defaults = ProfilesService.DEFAULT_FILTER_OPTIONS;
    return (
      sortOrder !== defaults.sortOrder ||
      (searchQuery ?? '').trim() !== '' ||
      profileStatus !== defaults.profileStatus ||
      starMatchScore != null
    );
  });

  /**
   * True when search text, a single status or star match narrow the list (sort order does not).
   * The default Active group is not counted: an empty Active list is not "no results for your
   * filters" (the empty state tells those two cases apart with the status counts).
   */
  readonly isNarrowed = computed(() => {
    const { searchQuery, profileStatus, starMatchScore } = this.filterOptions();
    return (
      (searchQuery ?? '').trim() !== '' ||
      (profileStatus != null && profileStatus !== 'ACTIVE') ||
      starMatchScore != null
    );
  });

  clearFilters(): void {
    this.filterOptions.set({ ...ProfilesService.DEFAULT_FILTER_OPTIONS });
  }

  private readonly writableTotalCount = signal<number>(0);
  readonly totalCount = this.writableTotalCount.asReadonly();

  /**
   * How many pages of PAGE_SIZE rows the list shows ("Show more" adds one). A full reload re-reads
   * that many rows from the top, so the list keeps its length; a new filter starts again at one.
   */
  private pagesShown = 1;
  /** Last document of the rows shown: "Show more" continues after it. */
  private lastDoc: QueryDocumentSnapshot | null = null;
  private lastFilterKey = '';
  /** Set by `refreshProfiles`: the next load recounts the total even if the filter is the same. */
  private forceRecount = false;

  private readonly writableLoadingMore = signal(false);
  /** True while "Show more" is fetching the next rows. */
  readonly loadingMore = this.writableLoadingMore.asReadonly();

  /** How long a delete stays undoable before the document is really deleted. */
  static readonly DELETE_UNDO_MS = 6000;
  /** How long a deleted card plays its collapse animation before it leaves the list. */
  static readonly DELETE_COLLAPSE_MS = 300;

  /**
   * Deletes still inside their undo window, keyed by profile id. `timer` is null once the real
   * delete has started (too late to undo). The row stays in the list, shown as pending, and still
   * counts in the total until the document is really gone; the list views read the published
   * `pendingDeleteStates` to draw it.
   */
  private readonly pendingDeletes = new Map<
    string,
    {
      timer: ReturnType<typeof setTimeout> | null;
      profile: ProfileDetail | undefined;
      endsAt: number;
      phase: PendingDeletePhase;
    }
  >();
  private readonly writablePendingDeletes = signal<ReadonlyMap<string, PendingDeleteState>>(
    new Map(),
  );
  /** What each list card needs to draw a delete that has not happened yet (by profile id). */
  readonly pendingDeleteStates = this.writablePendingDeletes.asReadonly();

  private publishPendingDeletes(): void {
    this.writablePendingDeletes.set(
      new Map(
        [...this.pendingDeletes].map(([id, { endsAt, phase }]) => [id, { endsAt, phase }] as const),
      ),
    );
  }

  /**
   * Set when a write may have changed which profiles match the active filters (or left the list
   * showing a profile that no longer matches). The next `refreshAfterWrite` then recounts;
   * otherwise it only re-reads the rows shown.
   */
  private matchesMayBeStale = false;

  private readonly writableDrawerState = signal<{
    isOpen: BrnDialogState;
    actionType: ToolbarAction | null;
    selectedProfileId: string | null;
  }>({ isOpen: 'closed', actionType: null, selectedProfileId: null });
  readonly drawerState = this.writableDrawerState.asReadonly();

  constructor() {
    // This service outlives the session, so drop everything tied to the signed-in user (filters,
    // rows shown, cached total, open drawer) as soon as they are signed out. Otherwise the next
    // login starts from the previous user's filters and a stale total.
    effect(() => {
      if (!this.authService.isAuthenticated()) {
        untracked(() => this.resetSessionState());
      }
    });
    // The status counts are a nice-to-have: a failure leaves the chips without numbers, but the
    // cause is still reported.
    effect(() => {
      const error = this.statusCountsResource.error();
      if (error) untracked(() => this.errorHandler.handleError(error));
    });
  }

  private resetSessionState(): void {
    // Pending deletes are dropped, not performed: signing out must never delete anything.
    this.pendingDeletes.forEach(({ timer }) => timer !== null && clearTimeout(timer));
    this.pendingDeletes.clear();
    this.publishPendingDeletes();
    this.clearFilters();
    this.pagesShown = 1;
    this.lastDoc = null;
    this.lastFilterKey = '';
    this.writableTotalCount.set(0);
    this.closeDrawer();
  }

  private readonly profilesResource = resource<ProfileDetail[], { filter: SortOption } | undefined>(
    {
      defaultValue: [],
      params: () =>
        this.authService.isAuthenticated() ? { filter: this.filterOptions() } : undefined,
      loader: async ({ params, abortSignal }) => {
        const { filter } = params;
        const filterKey = this.buildFilterKey(filter);
        const filterChanged = filterKey !== this.lastFilterKey;
        const recount = filterChanged || this.forceRecount;
        // A new filter starts from one page; a reload keeps what "Show more" had added.
        const pages = filterChanged ? 1 : this.pagesShown;

        let total: number;
        let profiles: ProfileDetail[];
        let lastDoc: QueryDocumentSnapshot | null = null;
        if (filter.searchQuery.trim() !== '') {
          // A search returns every match at once, so its total is the size of that one result set.
          profiles = await this.getFilteredProfilesBySearch(filter);
          total = recount ? profiles.length : this.totalCount();
        } else {
          total = recount ? await this.getProfilesCount(filter) : this.totalCount();
          ({ profiles, lastDoc } = await this.getFirstRows(
            filter,
            pages * ProfilesService.PAGE_SIZE,
          ));
        }

        // Published only for the current load and only after everything succeeded, so a slow,
        // superseded load never overwrites a newer one's total or cursor, and a failed load is
        // retried by the next one instead of leaving a stale total behind.
        if (!abortSignal.aborted) {
          this.pagesShown = pages;
          this.lastDoc = lastDoc;
          this.writableTotalCount.set(total);
          this.lastFilterKey = filterKey;
          this.forceRecount = false;
        }

        // Pending deletes stay in the list (drawn as pending) until their document is really gone.
        return profiles.map((profile) => this.withStatusDisplay(profile));
      },
    },
  );

  /** The loaded rows for the list views to read. Only this service loads, edits or reloads it. */
  readonly profiles = this.profilesResource.asReadonly();

  /** More rows exist after the ones shown (never during a search, which shows every match). */
  readonly hasMore = computed(
    () =>
      this.filterOptions().searchQuery.trim() === '' &&
      this.profilesResource.hasValue() &&
      this.profilesResource.value().length < this.totalCount(),
  );

  /**
   * Appends the next PAGE_SIZE rows below the ones shown. The rows are added to the loaded list
   * directly (not through a reload), so nothing already on screen flickers or moves. Errors are
   * re-thrown for the caller to tell the user.
   */
  async showMore(): Promise<void> {
    if (this.writableLoadingMore() || !this.lastDoc || !this.hasMore()) return;
    const filter = this.filterOptions();
    const filterKey = this.buildFilterKey(filter);
    const after = this.lastDoc;
    this.writableLoadingMore.set(true);
    try {
      const firestore = await this.loadFirestore();
      const { getDocs, limit, query, startAfter } = firestore.api;
      const snapshot = await getDocs(
        query(
          this.buildBaseQuery(firestore, filter),
          startAfter(after),
          limit(ProfilesService.PAGE_SIZE),
        ),
      );
      // The filter changed (or a reload replaced the rows) while this was in flight.
      if (filterKey !== this.lastFilterKey || after !== this.lastDoc) return;
      if (!this.profilesResource.hasValue()) return;
      const next = this.sortWithRejectedLast(snapshot.docs.map((d) => this.mapDocToProfile(d))).map(
        (profile) => this.withStatusDisplay(profile),
      );
      this.lastDoc = snapshot.docs.at(-1) ?? this.lastDoc;
      this.pagesShown++;
      this.profilesResource.value.update((rows) => {
        // A contact stamped meanwhile can move a shown profile further down; never list it twice.
        const shown = new Set(rows.map((row) => String(row.id)));
        return [...rows, ...next.filter((row) => !shown.has(String(row.id)))];
      });
    } finally {
      this.writableLoadingMore.set(false);
    }
  }

  /** Re-reads the rows shown, keeping the total. */
  reloadPage(): void {
    this.profilesResource.reload();
  }

  /** Bumped after writes that can move a profile between statuses, so the chip counts re-run. */
  private readonly countsVersion = signal(0);

  /**
   * How many profiles each status chip stands for, under the star-match filter (search does not
   * apply: the chips say how big each group is). One count per status; Active and All are sums.
   */
  /** Only the star-match filter changes the counts; search, status and sort must not re-run them. */
  private readonly countsStarFilter = computed(() => this.filterOptions().starMatchScore);

  private readonly statusCountsResource = resource({
    params: () =>
      this.authService.isAuthenticated()
        ? { starMatchScore: this.countsStarFilter(), version: this.countsVersion() }
        : undefined,
    loader: async ({ params }) => {
      const firestore = await this.loadFirestore();
      const { count, getAggregate, query, where } = firestore.api;
      const keys = Object.keys(PROFILE_STATUS) as ProfileStatusKey[];
      const totals = await Promise.all(
        keys.map(async (key) => {
          let q = query(firestore.profiles, where('profileStatusId', '==', key));
          if (params.starMatchScore !== null && params.starMatchScore !== undefined) {
            q = query(q, where('starMatchScore', '==', params.starMatchScore));
          }
          const snapshot = await getAggregate(q, { total: count() });
          return [key, snapshot.data().total] as const;
        }),
      );
      return Object.fromEntries(totals) as Record<ProfileStatusKey, number>;
    },
  });

  /** Counts for the status chips, or undefined while they load (or if they failed). */
  readonly statusCounts = computed<StatusCounts | undefined>(() => {
    if (!this.statusCountsResource.hasValue()) return undefined;
    const perStatus = this.statusCountsResource.value();
    const sum = (keys: readonly ProfileStatusKey[]) =>
      keys.reduce((total, key) => total + (perStatus[key] ?? 0), 0);
    return {
      ...perStatus,
      ACTIVE: sum(ACTIVE_STATUSES),
      ALL: sum(Object.keys(PROFILE_STATUS) as ProfileStatusKey[]),
    };
  });

  private refreshStatusCounts(): void {
    this.countsVersion.update((version) => version + 1);
  }

  /** Adds the derived status label and badge colour used by the list views. */
  private withStatusDisplay(profile: ProfileDetail): ProfileDetail {
    return {
      ...profile,
      profileStatus: PROFILE_STATUS[profile.profileStatusId as keyof typeof PROFILE_STATUS],
      profileStatusColor:
        PROFILE_STATUS_STYLES[profile.profileStatusId as keyof typeof PROFILE_STATUS_STYLES]?.badge,
    };
  }

  /** Stable string key representing only the filter fields (not how many rows are shown). */
  private buildFilterKey(filter: SortOption): string {
    return `${filter.sortOrder}|${filter.searchQuery}|${filter.profileStatus}|${filter.starMatchScore}`;
  }

  /** Narrows a query to the status filter: one status, the Active group, or nothing (All). */
  private withStatusFilter(
    { api }: FirestoreHandle,
    q: Query<DocumentData>,
    filter: SortOption,
  ): Query<DocumentData> {
    const { query, where } = api;
    if (filter.profileStatus === 'ACTIVE') {
      return query(q, where('profileStatusId', 'in', [...ACTIVE_STATUSES]));
    }
    if (filter.profileStatus) {
      return query(q, where('profileStatusId', '==', filter.profileStatus));
    }
    return q;
  }

  /**
   * Base query with all where/orderBy clauses applied — no limit or cursor. "Waiting longest" is
   * lastContactedAt ascending: never-contacted profiles (null) come first, then the oldest contact.
   * Documents without the field at all (not yet backfilled) are left out by Firestore's orderBy.
   */
  private buildBaseQuery(firestore: FirestoreHandle, filter: SortOption): Query<DocumentData> {
    const { orderBy, query, where } = firestore.api;
    let q = this.withStatusFilter(firestore, query(firestore.profiles), filter);
    if (filter.starMatchScore !== null && filter.starMatchScore !== undefined) {
      q = query(q, where('starMatchScore', '==', filter.starMatchScore));
    }
    if (filter.sortOrder === 'waiting') {
      return query(q, orderBy('lastContactedAt', 'asc'), orderBy('createdAt', 'asc'));
    }
    const direction: OrderByDirection = filter.sortOrder === 'newest' ? 'desc' : 'asc';
    return query(q, orderBy('createdAt', direction));
  }

  /** Total document count for the current filters — uses server-side aggregation (no document download). */
  private async getProfilesCount(filter: SortOption): Promise<number> {
    const firestore = await this.loadFirestore();
    const { count, getAggregate } = firestore.api;
    const snapshot = await getAggregate(this.buildBaseQuery(firestore, filter), {
      total: count(),
    });
    return snapshot.data().total;
  }

  /** The first `rowCount` rows for the filters, and the last document (for "Show more"). */
  private async getFirstRows(
    filter: SortOption,
    rowCount: number,
  ): Promise<{ profiles: ProfileDetail[]; lastDoc: QueryDocumentSnapshot | null }> {
    const firestore = await this.loadFirestore();
    const { getDocs, limit, query } = firestore.api;
    const snapshot = await getDocs(query(this.buildBaseQuery(firestore, filter), limit(rowCount)));
    return {
      profiles: this.sortWithRejectedLast(snapshot.docs.map((d) => this.mapDocToProfile(d))),
      lastDoc: snapshot.docs.at(-1) ?? null,
    };
  }

  /**
   * Search by the start of the name, the full matrimonyId or the full mobileNumber (decision 8 in
   * mockups/ux-decisions.md: ID and phone stay exact). Firestore has no OR across fields, so these
   * are parallel queries; their results are merged and sorted here in the chosen order.
   */
  private async getFilteredProfilesBySearch(filter: SortOption): Promise<ProfileDetail[]> {
    const trimmedSearch = filter.searchQuery.trim();
    const firestore = await this.loadFirestore();
    const { getDocs, orderBy, query, where } = firestore.api;

    const withCommonFilters = (base: Query<DocumentData>): Query<DocumentData> => {
      let q = this.withStatusFilter(firestore, base, filter);
      if (filter.starMatchScore !== null && filter.starMatchScore !== undefined) {
        q = query(q, where('starMatchScore', '==', filter.starMatchScore));
      }
      return q;
    };

    // Stored numbers are always canonical ("+91XXXXXXXXXX"), so a phone search is canonicalized
    // the same way; non-phone text falls through as-is so exact matching is unchanged.
    const canonicalMobile = toCanonicalMobileNumber(trimmedSearch);
    const mobileSearch = canonicalMobile ?? trimmedSearch;

    const searches = [
      getDocs(
        withCommonFilters(query(firestore.profiles, where('matrimonyId', '==', trimmedSearch))),
      ),
      getDocs(
        withCommonFilters(query(firestore.profiles, where('mobileNumber', '==', mobileSearch))),
      ),
    ];
    // Name prefix: a range on nameLower, which Firestore requires to be the first orderBy (so the
    // merged result is sorted below). Skipped for a phone number, which is never a name.
    if (canonicalMobile === null) {
      const key = toNameSearchKey(trimmedSearch);
      searches.push(
        getDocs(
          query(
            withCommonFilters(
              query(
                firestore.profiles,
                where('nameLower', '>=', key),
                where('nameLower', '<', `${key}`),
              ),
            ),
            orderBy('nameLower'),
          ),
        ),
      );
    }

    const byId = new Map<string, ProfileDetail>();
    for (const snapshot of await Promise.all(searches)) {
      for (const d of snapshot.docs) {
        byId.set(d.id, this.mapDocToProfile(d));
      }
    }
    return this.sortWithRejectedLast(this.sortRows([...byId.values()], filter));
  }

  /** Sorts rows in memory the way `buildBaseQuery` orders them (for merged search results). */
  private sortRows(rows: ProfileDetail[], filter: SortOption): ProfileDetail[] {
    const time = (date: Date | undefined) => date?.getTime() ?? 0;
    if (filter.sortOrder === 'waiting') {
      // Never contacted (no lastContactedAt) first, like null in Firestore's ascending order.
      return rows.sort(
        (a, b) =>
          (a.lastContactedAt ? 1 : 0) - (b.lastContactedAt ? 1 : 0) ||
          time(a.lastContactedAt) - time(b.lastContactedAt) ||
          time(a.createdAt) - time(b.createdAt),
      );
    }
    const direction = filter.sortOrder === 'newest' ? -1 : 1;
    return rows.sort((a, b) => direction * (time(a.createdAt) - time(b.createdAt)));
  }

  /** Moves rejected profiles to the end while preserving relative order of others. */
  private sortWithRejectedLast(profiles: ProfileDetail[]): ProfileDetail[] {
    return profiles.sort((a, b) => {
      const aRejected = a.profileStatusId === 'REJECTED';
      const bRejected = b.profileStatusId === 'REJECTED';
      if (aRejected === bRejected) return 0;
      return aRejected ? 1 : -1;
    });
  }

  /** A profile of the currently loaded list (what the user is looking at), if it is in there. */
  findLoadedProfile(id: string): ProfileDetail | undefined {
    return this.profilesResource.hasValue()
      ? this.profilesResource.value().find((profile) => String(profile.id) === id)
      : undefined;
  }

  /**
   * Re-runs the current query and recounts (the list and the status chips). Use it when the list
   * or its total may be wrong (a failed load, a failed delete); writes that cannot change which
   * profiles match use `refreshAfterWrite` instead.
   */
  refreshProfiles(): void {
    this.forceRecount = true;
    this.matchesMayBeStale = false;
    this.refreshStatusCounts();
    this.profilesResource.reload();
  }

  /**
   * Refreshes the list after a save or a note. Re-reads the rows shown (a contact can change their
   * order), keeping the total unless the write may have changed which profiles match the filters
   * (a status, star match, name, ID or number edit under the filter that uses it): then it
   * recounts like `refreshProfiles`.
   */
  refreshAfterWrite(): void {
    if (this.matchesMayBeStale) {
      this.refreshProfiles();
    } else {
      this.refreshStatusCounts();
      this.profilesResource.reload();
    }
  }

  /**
   * Shows the home screen from the top with the default filters, e.g. right after a create: a new
   * profile has never been contacted, so it is near the top of "waiting longest". Clearing the
   * key makes that run recount and start from one page even when the filters were already default.
   */
  showFirstPageUnfiltered(): void {
    this.lastFilterKey = '';
    this.refreshStatusCounts();
    const alreadyDefault = !this.filterHasValue();
    this.clearFilters();
    // Already on the defaults: the filter signal did not change, so reload explicitly.
    if (alreadyDefault) this.profilesResource.reload();
  }

  /**
   * Delayed delete: the row stays in the list, drawn as pending, for DELETE_UNDO_MS, during which
   * `undoDelete(id)` cancels it; only then is the document really deleted. Closing the tab or
   * signing out inside the window simply means it is not deleted (the safe direction). Telling the
   * user (Undo toast, failure toast) is the caller's job: `onFailed` runs when the real delete
   * fails, after which the card is back to normal. Returns false if this id is already pending.
   */
  scheduleDelete(id: string, profile: ProfileDetail | undefined, onFailed: () => void): boolean {
    if (this.pendingDeletes.has(id)) {
      return false;
    }
    const timer = setTimeout(
      () => void this.finishDelete(id, onFailed),
      ProfilesService.DELETE_UNDO_MS,
    );
    this.pendingDeletes.set(id, {
      timer,
      profile,
      endsAt: Date.now() + ProfilesService.DELETE_UNDO_MS,
      phase: 'counting',
    });
    this.publishPendingDeletes();
    return true;
  }

  /** Cancels a delete still inside its undo window. False when it is too late or already reset. */
  undoDelete(id: string): boolean {
    const pending = this.pendingDeletes.get(id);
    // Nothing to undo once the real delete has started (timer is null) or the session was reset.
    if (!pending || pending.timer === null) {
      return false;
    }
    clearTimeout(pending.timer);
    this.pendingDeletes.delete(id);
    // Nothing was deleted and the row never left the list, so the card just goes back to normal.
    this.publishPendingDeletes();
    return true;
  }

  private setPendingPhase(id: string, phase: PendingDeletePhase, timer: null): void {
    const pending = this.pendingDeletes.get(id);
    if (pending) {
      this.pendingDeletes.set(id, { ...pending, timer, phase });
      this.publishPendingDeletes();
    }
  }

  private async finishDelete(id: string, onFailed: () => void): Promise<void> {
    const pending = this.pendingDeletes.get(id);
    if (!pending) {
      return;
    }
    this.setPendingPhase(id, 'deleting', null);
    try {
      const { api, db } = await this.loadFirestore();
      await api.deleteDoc(api.doc(db, 'profiles', id));
    } catch (error) {
      this.errorHandler.handleError(error);
      // The row never left the list and the total never changed: the card is simply back to normal.
      this.pendingDeletes.delete(id);
      this.publishPendingDeletes();
      onFailed();
      return;
    }
    // Let the card play its collapse animation, then take it out of the list.
    this.setPendingPhase(id, 'collapsing', null);
    setTimeout(() => this.removeDeletedRow(id, pending), ProfilesService.DELETE_COLLAPSE_MS);
  }

  /**
   * The document is gone and the card has collapsed: drop the row and the count. The rows after it
   * simply move up; "Show more" still continues after the last row shown.
   */
  private removeDeletedRow(id: string, pending: { profile: ProfileDetail | undefined }): void {
    // Signing out in the meantime already cleared everything.
    if (!this.pendingDeletes.has(id)) {
      return;
    }
    this.pendingDeletes.delete(id);
    this.publishPendingDeletes();
    this.refreshStatusCounts();
    if (this.profilesResource.hasValue()) {
      this.profilesResource.value.update((rows) => rows.filter((row) => String(row.id) !== id));
    }
    if (!pending.profile) {
      this.refreshProfiles();
      return;
    }
    if (this.matchesFilter(pending.profile, this.filterOptions())) {
      this.writableTotalCount.update((total) => Math.max(0, total - 1));
    }
  }

  /** Whether a profile belongs in the list for this filter (status, star match and search). */
  private matchesFilter(profile: ProfileDetail, filter: SortOption): boolean {
    const search = filter.searchQuery.trim();
    const canonicalMobile = toCanonicalMobileNumber(search);
    const mobileSearch = canonicalMobile ?? search;
    const statusOk =
      filter.profileStatus === null ||
      (filter.profileStatus === 'ACTIVE'
        ? ACTIVE_STATUSES.includes(profile.profileStatusId as ProfileStatusKey)
        : profile.profileStatusId === filter.profileStatus);
    const starOk =
      filter.starMatchScore === null ||
      filter.starMatchScore === undefined ||
      profile.starMatchScore === filter.starMatchScore;
    const nameOk =
      canonicalMobile === null &&
      toNameSearchKey(profile.name ?? '').startsWith(toNameSearchKey(search));
    const searchOk =
      search === '' ||
      profile.matrimonyId === search ||
      profile.mobileNumber === mobileSearch ||
      nameOk;
    return statusOk && starOk && searchOk;
  }

  /**
   * Saves an edit. `contact: true` also stamps `lastContactedAt` (a status change is contact; a
   * plain edit such as fixing a typo is not, so it does not move the profile in "waiting longest").
   */
  async updateProfile(
    id: string,
    profileData: Partial<ProfileDetail>,
    { contact = false }: { contact?: boolean } = {},
  ): Promise<void> {
    // The loaded profile also carries values that are not stored fields to write back: the
    // document id (derived), createdAt/updatedAt (immutable creation time, server-set update
    // time) and the server-maintained lastContactedAt/nameLower. Sending them persisted a stray
    // `id` and rewrote createdAt on every edit.
    const {
      id: _id,
      createdAt: _createdAt,
      updatedAt: _updatedAt,
      lastContactedAt: _lastContactedAt,
      nameLower: _nameLower,
      ...fields
    } = profileData;
    const previous = this.profilesResource.hasValue()
      ? this.profilesResource.value().find((row) => String(row.id) === id)
      : undefined;
    // An edit-form save that changes the status or adds a note is contact as well.
    const isContact =
      contact ||
      (!!previous &&
        (('profileStatusId' in fields && fields.profileStatusId !== previous.profileStatusId) ||
          (fields.comments?.length ?? 0) > (previous.comments?.length ?? 0)));
    const { api, db } = await this.loadFirestore();
    const docRef = api.doc(db, 'profiles', id);
    await api.updateDoc(docRef, {
      ...fields,
      ...(typeof fields.name === 'string' ? { nameLower: toNameSearchKey(fields.name) } : {}),
      ...(isContact ? { lastContactedAt: api.serverTimestamp() } : {}),
      updatedAt: api.serverTimestamp(),
    });
    if (this.editMayChangeMatches(previous, fields)) {
      this.matchesMayBeStale = true;
    }
  }

  /**
   * Whether a write to these fields can add or remove the profile from the current list: only a
   * field that a filter in use matches on counts. A profile that is not in the loaded rows could
   * be anything, so that is treated as a possible change.
   */
  private editMayChangeMatches(
    previous: ProfileDetail | undefined,
    fields: Partial<ProfileDetail>,
  ): boolean {
    if (!previous) return true;
    const filter = this.filterOptions();
    const changed = (key: keyof ProfileDetail) => key in fields && fields[key] !== previous[key];
    return (
      (!!filter.profileStatus && changed('profileStatusId')) ||
      (filter.starMatchScore !== null &&
        filter.starMatchScore !== undefined &&
        changed('starMatchScore')) ||
      (filter.searchQuery.trim() !== '' &&
        (changed('matrimonyId') || changed('mobileNumber') || changed('name')))
    );
  }

  /**
   * Changes only the status of a profile, optimistically: the matching row of the loaded list is
   * updated at once and restored if the write fails (the error is re-thrown for the caller).
   * The list is deliberately NOT reloaded, so the card keeps its place and any status filter
   * keeps showing it until the next reload or filter change. Undo is just another call with the
   * previous id (it bumps `updatedAt` again, as the app keeps no history).
   */
  async updateProfileStatus(id: string, statusId: keyof typeof PROFILE_STATUS): Promise<void> {
    const previous = this.profilesResource.hasValue()
      ? (this.profilesResource.value().find((p) => String(p.id) === id)?.profileStatusId ?? null)
      : null;
    this.setRowStatus(id, statusId);
    try {
      await this.updateProfile(id, { profileStatusId: statusId }, { contact: true });
      this.refreshStatusCounts();
      // The list is not reloaded here, so under a status filter the card stays and the total is
      // off by one until something refreshes it; make that next refresh a recount.
      if (this.filterOptions().profileStatus) this.matchesMayBeStale = true;
    } catch (error) {
      if (previous) this.setRowStatus(id, previous);
      throw error;
    }
  }

  private setRowStatus(id: string, statusId: keyof typeof PROFILE_STATUS): void {
    if (!this.profilesResource.hasValue()) return;
    this.profilesResource.value.update((rows) =>
      rows.map((row) =>
        String(row.id) === id ? this.withStatusDisplay({ ...row, profileStatusId: statusId }) : row,
      ),
    );
  }

  /**
   * Appends one note with `arrayUnion` instead of rewriting the whole `comments` array, so notes
   * added elsewhere (or legacy ones) between load and save are never overwritten.
   */
  async addNote(id: string, value: string): Promise<Comment> {
    const note: Comment = { value, createDateAndTime: new Date() };
    const { api, db } = await this.loadFirestore();
    const docRef = api.doc(db, 'profiles', id);
    await api.updateDoc(docRef, {
      comments: api.arrayUnion(note),
      lastContactedAt: api.serverTimestamp(),
      updatedAt: api.serverTimestamp(),
    });
    return note;
  }

  /**
   * Records a call or WhatsApp tap as contact (`lastContactedAt` only; `updatedAt` is left alone,
   * as nothing about the profile changed). Fire and forget: the call or chat must open whatever
   * happens here, so a failure is only reported, never thrown.
   */
  async recordContact(id: string): Promise<void> {
    try {
      const { api, db } = await this.loadFirestore();
      await api.updateDoc(api.doc(db, 'profiles', id), {
        lastContactedAt: api.serverTimestamp(),
      });
    } catch (error) {
      this.errorHandler.handleError(error);
    }
  }

  async addProfile(profileData: Partial<ProfileDetail>) {
    const { api, profiles } = await this.loadFirestore();
    const profileToAdd = {
      ...profileData,
      ...(typeof profileData.name === 'string'
        ? { nameLower: toNameSearchKey(profileData.name) }
        : {}),
      createdAt: api.serverTimestamp(),
      updatedAt: api.serverTimestamp(),
      // Never contacted yet: null sorts first in "waiting longest", so a new profile is near the
      // top of the home screen (a missing field would leave it out of that sort altogether).
      lastContactedAt: null,
    };
    return api.addDoc(profiles, profileToAdd);
  }

  /**
   * Looks for another profile that already uses the given Matrimony ID or mobile number (both
   * exact matches, so pass them in the stored form: trimmed ID, canonical "+91…" number). The
   * profile being edited is excluded through `excludeId`. A field that is left out is not checked.
   *
   * Fails open: if a lookup errors, that field is reported as free, so a flaky query never stops
   * someone from saving. This is a client-side check only; two saves at the same moment can still
   * both pass it.
   */
  async findDuplicates(criteria: {
    matrimonyId?: string;
    mobileNumber?: string;
    excludeId?: string | null;
  }): Promise<{ matrimonyId?: DuplicateOwner; mobileNumber?: DuplicateOwner }> {
    const lookup = async (
      field: 'matrimonyId' | 'mobileNumber',
      value: string | undefined,
    ): Promise<DuplicateOwner | undefined> => {
      if (!value) return undefined;
      try {
        // limit(2): one of the hits may be the profile being edited.
        const { api, profiles } = await this.loadFirestore();
        const snapshot = await api.getDocs(
          api.query(profiles, api.where(field, '==', value), api.limit(2)),
        );
        const other = snapshot.docs.find((doc) => doc.id !== criteria.excludeId);
        if (!other) return undefined;
        const data = other.data();
        return { name: String(data['name'] ?? ''), matrimonyId: String(data['matrimonyId'] ?? '') };
      } catch (error) {
        // A failed check must not block saving, but the cause should not vanish.
        this.errorHandler.handleError(error);
        return undefined;
      }
    };
    const [matrimonyId, mobileNumber] = await Promise.all([
      lookup('matrimonyId', criteria.matrimonyId),
      lookup('mobileNumber', criteria.mobileNumber),
    ]);
    return { matrimonyId, mobileNumber };
  }

  async getProfileById(id: string): Promise<ProfileDetail | null> {
    const { api, db } = await this.loadFirestore();
    const docSnap = await api.getDoc(api.doc(db, 'profiles', id));
    if (docSnap.exists()) {
      return this.mapDocToProfile(docSnap);
    }
    return null;
  }

  openDrawer(actionType: ToolbarAction, profileId: string | null): void {
    this.writableDrawerState.set({
      isOpen: 'open',
      actionType,
      selectedProfileId: profileId,
    });
  }

  closeDrawer(): void {
    this.writableDrawerState.set({ isOpen: 'closed', actionType: null, selectedProfileId: null });
  }

  private mapDocToProfile(doc: QueryDocumentSnapshot | DocumentSnapshot): ProfileDetail {
    const data = doc.data();
    const comments: Comment[] = (data?.['comments'] || []).map(
      (comment: { value?: string; createDateAndTime?: { toDate: () => Date } } | string) => {
        if (typeof comment === 'string') {
          return { value: comment, createDateAndTime: new Date() };
        }
        return {
          value: comment.value || '',
          createDateAndTime: comment.createDateAndTime?.toDate?.() || new Date(),
        };
      },
    );

    return {
      id: doc.id,
      ...data,
      comments,
      createdAt: data?.['createdAt']?.toDate() || new Date(),
      updatedAt: data?.['updatedAt']?.toDate() || new Date(),
      // Absent on documents the backfill has not reached yet.
      lastContactedAt: data?.['lastContactedAt']?.toDate?.(),
    } as unknown as ProfileDetail;
  }
}
