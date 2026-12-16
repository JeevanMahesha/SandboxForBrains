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
  linkedSignal,
} from '@angular/core';
import { BrnDialogState } from '@spartan-ng/brain/dialog';
import type {
  DocumentData,
  DocumentSnapshot,
  OrderByDirection,
  Query,
  QueryDocumentSnapshot,
} from 'firebase/firestore/lite';
import { PROFILE_STATUS, PROFILE_STATUS_STYLES } from '../constant/common.const';
import type { FirestoreHandle } from '../firebase/firestore';
import { FIRESTORE } from '../firebase/provide-firebase';
import { Comment, ProfileDetail } from '../models/profile.model';
import { SortOption, ToolbarAction } from '../models/toolbar.model';
import { toCanonicalMobileNumber } from '../utils/mobile-number.util';
import { toNameSearchKey } from '../utils/name-search.util';
import { AuthService } from './auth.service';

/** The existing profile that already uses a Matrimony ID or mobile number. */
/** `counting`: undo still possible; `deleting`: the request is in flight; `collapsing`: it worked. */
export type PendingDeletePhase = 'counting' | 'deleting' | 'collapsing';

/** What a list card needs to show a delete that is waiting for its undo window to end. */
export interface PendingDeleteState {
  /** `Date.now()` when the real delete starts. */
  endsAt: number;
  phase: PendingDeletePhase;
}

export interface DuplicateOwner {
  name: string;
  matrimonyId: string;
}

@Service()
export class ProfilesService {
  private authService = inject(AuthService);
  /** Loads Firestore on first use (a separate chunk, so `/login` never downloads it). */
  private loadFirestore = inject(FIRESTORE);
  private errorHandler = inject(ErrorHandler);

  /** The filter state with nothing narrowed: newest first, no search, status or star match. */
  static readonly DEFAULT_FILTER_OPTIONS: SortOption = {
    viewOrderCheck: true,
    searchQuery: '',
    profileStatus: null,
    starMatchScore: null,
  };

  public readonly filterOptions: WritableSignal<SortOption> = signal({
    ...ProfilesService.DEFAULT_FILTER_OPTIONS,
  });

  /** True when the sort order, search text, status or star match differ from the defaults. */
  readonly filterHasValue = computed(() => {
    const { viewOrderCheck, searchQuery, profileStatus, starMatchScore } = this.filterOptions();
    return (
      viewOrderCheck !== true ||
      (searchQuery ?? '').trim() !== '' ||
      profileStatus != null ||
      starMatchScore != null
    );
  });

  /** True when search text, status or star match narrow the list (sort order does not). */
  readonly isNarrowed = computed(() => {
    const { searchQuery, profileStatus, starMatchScore } = this.filterOptions();
    return (searchQuery ?? '').trim() !== '' || profileStatus != null || starMatchScore != null;
  });

  clearFilters(): void {
    this.filterOptions.set({ ...ProfilesService.DEFAULT_FILTER_OPTIONS });
  }

  /**
   * Back to the first page whenever the filters change. A linkedSignal makes that part of the same
   * update as the filter change, so the resource never sees (new filter, old page) and fires a
   * throwaway load in between. Only this service writes it (`setPage`, `setPageSize` and the
   * delete flow); components read the read-only `pageState`.
   */
  private readonly writablePageState = linkedSignal<
    SortOption,
    { pageIndex: number; pageSize: number }
  >({
    source: this.filterOptions,
    computation: (_filter, previous) => ({
      pageIndex: 0,
      pageSize: previous?.value.pageSize ?? 12,
    }),
  });
  readonly pageState = this.writablePageState.asReadonly();

  private readonly writableTotalCount = signal<number>(0);
  readonly totalCount = this.writableTotalCount.asReadonly();

  private cursorCache = new Map<number, QueryDocumentSnapshot | null>();
  /** The page size the cached cursors were recorded with: they mean nothing for another size. */
  private cursorPageSize = 0;
  private lastFilterKey = '';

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
      /** The page the row was on, so the cursors after it can be dropped once it is really gone. */
      pageIndex: number;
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
   * showing a profile that no longer matches). The next `refreshAfterWrite` then recounts and
   * drops the cursors; otherwise it only re-reads the current page.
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
    // page, cursors, cached total, open drawer) as soon as they are signed out. Otherwise the
    // next login starts from the previous user's filters and a stale total.
    effect(() => {
      if (!this.authService.isAuthenticated()) {
        untracked(() => this.resetSessionState());
      }
    });
  }

  private resetSessionState(): void {
    // Pending deletes are dropped, not performed: signing out must never delete anything.
    this.pendingDeletes.forEach(({ timer }) => timer !== null && clearTimeout(timer));
    this.pendingDeletes.clear();
    this.publishPendingDeletes();
    this.clearFilters();
    this.writablePageState.set({ pageIndex: 0, pageSize: 12 });
    this.cursorCache.clear();
    this.lastFilterKey = '';
    this.writableTotalCount.set(0);
    this.closeDrawer();
  }

  private readonly profilesResource = resource<
    ProfileDetail[],
    { filter: SortOption; page: { pageIndex: number; pageSize: number } } | undefined
  >({
    defaultValue: [],
    params: () =>
      this.authService.isAuthenticated()
        ? { filter: this.filterOptions(), page: this.pageState() }
        : undefined,
    loader: async ({ params, abortSignal }) => {
      const { filter, page } = params;
      const filterKey = this.buildFilterKey(filter);
      const filterChanged = filterKey !== this.lastFilterKey;

      // Work on private copies of the shared state. This load may be superseded (a newer filter or
      // page) while its requests are in flight; publishing straight into the service would let a
      // slow, stale response overwrite the newer one's total and page cursors.
      const cursors =
        filterChanged || this.cursorPageSize !== page.pageSize
          ? new Map<number, QueryDocumentSnapshot | null>()
          : new Map(this.cursorCache);
      let total: number;
      let profiles: ProfileDetail[];
      if (filter.searchQuery.trim() !== '') {
        // A search returns every match at once, so its total is the size of that one result set
        // (counting it separately used to run the same two queries a second time).
        profiles = await this.getFilteredProfilesBySearch(filter);
        total = filterChanged ? profiles.length : this.totalCount();
      } else {
        total = filterChanged ? await this.getProfilesCount(filter) : this.totalCount();
        profiles = await this.getProfilePage(filter, page.pageIndex, page.pageSize, cursors);
      }

      // Published only for the current load and only after everything succeeded, so a failed
      // count or page is retried by the next load instead of leaving a stale total behind.
      if (!abortSignal.aborted) {
        this.cursorCache = cursors;
        this.cursorPageSize = page.pageSize;
        this.writableTotalCount.set(total);
        this.lastFilterKey = filterKey;
      }

      // Pending deletes stay in the list (drawn as pending) until their document is really gone.
      return profiles.map((profile) => this.withStatusDisplay(profile));
    },
  });

  /** The loaded page for the list views to read. Only this service loads, edits or reloads it. */
  readonly profiles = this.profilesResource.asReadonly();

  /** Re-reads the current page, keeping the total and the page cursors. */
  reloadPage(): void {
    this.profilesResource.reload();
  }

  /** 1-based page number from the pager. */
  setPage(page: number): void {
    this.writablePageState.update((state) => ({ ...state, pageIndex: page - 1 }));
  }

  /** A new page size starts again from the first page. */
  setPageSize(pageSize: number): void {
    this.writablePageState.set({ pageIndex: 0, pageSize });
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

  /** Stable string key representing only the filter fields (not pagination). */
  private buildFilterKey(filter: SortOption): string {
    return `${filter.viewOrderCheck}|${filter.searchQuery}|${filter.profileStatus}|${filter.starMatchScore}`;
  }

  /** Base query with all where/orderBy clauses applied — no limit or cursor. */
  private buildBaseQuery(
    { api, profiles }: FirestoreHandle,
    filter: SortOption,
    sortField = 'createdAt',
  ): Query<DocumentData> {
    const { orderBy, query, where } = api;
    // viewOrderCheck is true for "Newest First" (descending) and false for "Oldest First"
    // (ascending) — see sortOrderToLabel in toolbar.ts.
    const sortDirectionStr: OrderByDirection = filter.viewOrderCheck ? 'desc' : 'asc';
    let q: Query<DocumentData> = query(profiles);
    if (filter.profileStatus) {
      q = query(q, where('profileStatusId', '==', filter.profileStatus));
    }
    if (filter.starMatchScore !== null && filter.starMatchScore !== undefined) {
      q = query(q, where('starMatchScore', '==', filter.starMatchScore));
    }
    return query(q, orderBy(sortField, sortDirectionStr));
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

  /**
   * Fetches one page of profiles using cursor-based pagination.
   * On cache miss for a non-first page, fetches all docs up to that page
   * and populates the cursor cache for all intermediate pages.
   */
  private async getProfilePage(
    filter: SortOption,
    pageIndex: number,
    pageSize: number,
    cursors: Map<number, QueryDocumentSnapshot | null>,
  ): Promise<ProfileDetail[]> {
    const cursor = cursors.get(pageIndex);

    if (pageIndex > 0 && cursor === undefined) {
      // Cache miss — user jumped to an unvisited page.
      // Fetch all docs up to the target page and build the full cursor chain.
      return this.fetchAndCacheUpToPage(filter, pageIndex, pageSize, cursors);
    }

    const firestore = await this.loadFirestore();
    const { getDocs, limit, query, startAfter } = firestore.api;
    const baseQuery = this.buildBaseQuery(firestore, filter);
    const pagedQuery = cursor
      ? query(baseQuery, startAfter(cursor), limit(pageSize))
      : query(baseQuery, limit(pageSize));

    const snapshot = await getDocs(pagedQuery);
    const lastDoc = snapshot.docs[snapshot.docs.length - 1] ?? null;
    if (lastDoc) {
      cursors.set(pageIndex + 1, lastDoc);
    }

    return this.sortWithRejectedLast(snapshot.docs.map((d) => this.mapDocToProfile(d)));
  }

  /**
   * Handles jumps to a page whose cursor is not known: reads from the nearest known cursor before
   * the target (or from the start when there is none) and caches the cursor of every page it
   * passes, so only the pages in between are downloaded.
   */
  private async fetchAndCacheUpToPage(
    filter: SortOption,
    targetPageIndex: number,
    pageSize: number,
    cursors: Map<number, QueryDocumentSnapshot | null>,
  ): Promise<ProfileDetail[]> {
    // The cursor stored for page i is the last document of page i - 1, so pages i, i + 1, ...
    // follow it.
    let firstPage = 0;
    let startCursor: QueryDocumentSnapshot | null = null;
    for (let i = targetPageIndex - 1; i > 0; i--) {
      const known = cursors.get(i);
      if (known) {
        firstPage = i;
        startCursor = known;
        break;
      }
    }

    const pagesToFetch = targetPageIndex - firstPage + 1;
    const firestore = await this.loadFirestore();
    const { getDocs, limit, query, startAfter } = firestore.api;
    const baseQuery = this.buildBaseQuery(firestore, filter);
    const snapshot = await getDocs(
      startCursor
        ? query(baseQuery, startAfter(startCursor), limit(pageSize * pagesToFetch))
        : query(baseQuery, limit(pageSize * pagesToFetch)),
    );
    const docs = snapshot.docs;

    // Populate cursor cache for all pages we now have data for.
    for (let i = 0; i < pagesToFetch; i++) {
      const lastDocOfPage = docs[Math.min((i + 1) * pageSize, docs.length) - 1];
      if (lastDocOfPage) {
        cursors.set(firstPage + i + 1, lastDocOfPage);
      }
    }

    const pageStart = (targetPageIndex - firstPage) * pageSize;
    return this.sortWithRejectedLast(
      docs.slice(pageStart, pageStart + pageSize).map((d) => this.mapDocToProfile(d)),
    );
  }

  /**
   * Search by the start of the name, the full matrimonyId or the full mobileNumber (decision 8 in
   * mockups/ux-decisions.md: ID and phone stay exact). Firestore has no OR across fields, so these
   * are parallel queries; their results are merged and sorted here.
   */
  private async getFilteredProfilesBySearch(filter: SortOption): Promise<ProfileDetail[]> {
    const trimmedSearch = filter.searchQuery.trim();
    // viewOrderCheck is true for "Newest First" (descending) and false for "Oldest First"
    // (ascending) — see sortOrderToLabel in toolbar.ts.
    const sortDirectionStr: OrderByDirection = filter.viewOrderCheck ? 'desc' : 'asc';
    const sortField = 'createdAt';
    const firestore = await this.loadFirestore();
    const { getDocs, orderBy, query, where } = firestore.api;

    const withCommonFilters = (base: Query<DocumentData>): Query<DocumentData> => {
      let q = base;
      if (filter.profileStatus) {
        q = query(q, where('profileStatusId', '==', filter.profileStatus));
      }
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
        query(
          withCommonFilters(query(firestore.profiles, where('matrimonyId', '==', trimmedSearch))),
          orderBy(sortField, sortDirectionStr),
        ),
      ),
      getDocs(
        query(
          withCommonFilters(query(firestore.profiles, where('mobileNumber', '==', mobileSearch))),
          orderBy(sortField, sortDirectionStr),
        ),
      ),
    ];
    // Name prefix: a range on nameLower, which Firestore requires to be the first orderBy (so the
    // merged result is re-sorted below). Skipped for a phone number, which is never a name.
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
    const direction = filter.viewOrderCheck ? -1 : 1;
    const byCreatedAt = [...byId.values()].sort(
      (a, b) => direction * ((a.createdAt?.getTime() ?? 0) - (b.createdAt?.getTime() ?? 0)),
    );
    return this.sortWithRejectedLast(byCreatedAt);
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
   * Re-runs the current query and recounts. Also drops the pagination cursors, which the loader
   * otherwise only does when the filters change. Use it when the list or its total may be wrong
   * (a failed load, a failed delete); writes that cannot change which profiles match use
   * `refreshAfterWrite` instead.
   */
  refreshProfiles(): void {
    this.lastFilterKey = '';
    this.matchesMayBeStale = false;
    this.profilesResource.reload();
  }

  /**
   * Refreshes the list after a save or a note. Re-reads the current page, but keeps the total and
   * the cursors unless the write may have changed which profiles match the filters (a status,
   * star match, ID or number edit under the filter that uses it): then it recounts like
   * `refreshProfiles`. A write never changes the sort field (`createdAt`), so the cursors stay
   * valid when it does not.
   */
  refreshAfterWrite(): void {
    if (this.matchesMayBeStale) {
      this.refreshProfiles();
    } else {
      this.profilesResource.reload();
    }
  }

  /** Forgets the cursors that start a page after `pageIndex`; those up to it are unaffected. */
  private dropCursorsAfter(pageIndex: number): void {
    for (const key of [...this.cursorCache.keys()]) {
      if (key > pageIndex) {
        this.cursorCache.delete(key);
      }
    }
  }

  /**
   * Shows the list from the top with no filters, e.g. right after a create, so the new profile
   * (newest first) is on screen whatever page or filter the user left the list on. Clearing the
   * filters publishes a new filter object, which also resets `pageState` to the first page and
   * re-runs the loader; the cleared key makes that run recount the total and drop old cursors.
   */
  showFirstPageUnfiltered(): void {
    this.lastFilterKey = '';
    this.clearFilters();
  }

  /**
   * After a delete, step back to the new last page when the deleted row was the only one on the
   * current last page, instead of reloading a page index that no longer exists (an empty page
   * that the pager then has to correct with a second load).
   */
  private refreshAfterDelete(deletedPageIndex: number): void {
    // The rows after the deleted one moved up, so the cursors that start a later page no longer
    // sit where they did; the ones up to its own page are before it and still valid. The total
    // already excludes this delete (adjusted when it finished), so there is no recount.
    this.dropCursorsAfter(deletedPageIndex);
    if (!this.stepBackIfPastLastPage()) {
      this.profilesResource.reload();
    }
  }

  /** Moves to the last page that still exists after the total shrank; true if it moved. */
  private stepBackIfPastLastPage(): boolean {
    const { pageIndex, pageSize } = this.pageState();
    const lastPageIndex = Math.max(0, Math.ceil(this.totalCount() / pageSize) - 1);
    if (pageIndex <= lastPageIndex) {
      return false;
    }
    // Changing the page re-runs the loader, which reuses the adjusted total.
    this.writablePageState.update((state) => ({ ...state, pageIndex: lastPageIndex }));
    return true;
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
      pageIndex: this.pageState().pageIndex,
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

  /** The document is gone and the card has collapsed: drop the row, the count and stale cursors. */
  private removeDeletedRow(
    id: string,
    pending: { profile: ProfileDetail | undefined; pageIndex: number },
  ): void {
    // Signing out in the meantime already cleared everything.
    if (!this.pendingDeletes.has(id)) {
      return;
    }
    this.pendingDeletes.delete(id);
    this.publishPendingDeletes();
    if (this.profilesResource.hasValue()) {
      this.profilesResource.value.update((rows) => rows.filter((row) => String(row.id) !== id));
    }
    if (pending.profile && !this.matchesFilter(pending.profile, this.filterOptions())) {
      // It was not part of the list the user is looking at now, so the total does not change.
      return;
    }
    if (!pending.profile) {
      this.refreshProfiles();
      return;
    }
    this.writableTotalCount.update((total) => Math.max(0, total - 1));
    this.refreshAfterDelete(pending.pageIndex);
  }

  /** Whether a profile belongs in the list for this filter (status, star match and search). */
  private matchesFilter(profile: ProfileDetail, filter: SortOption): boolean {
    const search = filter.searchQuery.trim();
    const canonicalMobile = toCanonicalMobileNumber(search);
    const mobileSearch = canonicalMobile ?? search;
    const statusOk = !filter.profileStatus || profile.profileStatusId === filter.profileStatus;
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
      // A new profile is "waiting" from the moment it is added.
      lastContactedAt: api.serverTimestamp(),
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
