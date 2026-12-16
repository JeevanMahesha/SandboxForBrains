import { Component, computed, input } from '@angular/core';

/** Soft tinted tile showing the first letters of a profile name (the calm look, decision 1). */
@Component({
  selector: 'app-profile-avatar',
  template: `{{ initials() }}`,
  host: {
    class:
      'bg-primary/10 text-primary dark:bg-primary/25 dark:text-foreground inline-grid shrink-0 place-items-center rounded-lg font-semibold',
    '[style.width.px]': 'size()',
    '[style.height.px]': 'size()',
    '[style.font-size.px]': 'size() * 0.36',
    '[attr.aria-hidden]': 'true',
  },
})
export class ProfileAvatar {
  readonly name = input('');
  readonly size = input(40);

  protected readonly initials = computed(() =>
    this.name()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((word) => word.charAt(0).toUpperCase())
      .join(''),
  );
}
