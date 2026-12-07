import { inject } from '@angular/core';
import { Router, Routes } from '@angular/router';

export const routes: Routes = [
  { path: 'macros', loadComponent: () => import('./macros/macro-menu.component').then((m) => m.MacroMenuComponent) },
  { path: 'regex-quick', loadComponent: () => import('./stash-search/quick-regex.component').then((m) => m.QuickRegexComponent) },
  { path: 'price', loadComponent: () => import('./price-check/price-check.component').then((m) => m.PriceCheckComponent) },
  { path: 'price-tip', loadComponent: () => import('./price-check/trade/price-tip.component').then((m) => m.PriceTipComponent) },
  { path: 'item', loadComponent: () => import('./item-check/item-info.component').then((m) => m.ItemInfoComponent) },
  { path: 'compare', loadComponent: () => import('./compare/compare-overlay.component').then((m) => m.CompareOverlayComponent) },
  { path: 'widget/alarm', loadComponent: () => import('./alarms/widget-alarm.component').then((m) => m.WidgetAlarmComponent) },
  { path: 'widget/note', loadComponent: () => import('./notes/widget-note.component').then((m) => m.WidgetNoteComponent) },
  { path: 'layouts', loadComponent: () => import('./leveling/zone-layouts.component').then((m) => m.ZoneLayoutsComponent) },
  { path: 'watch-card', loadComponent: () => import('./trade-watch/watch-card.component').then((m) => m.WatchCardComponent) },
  { path: 'hud', loadComponent: () => import('./leveling/hud.component').then((m) => m.HudComponent) },
  // --- slot: gems ---
  { path: 'gems', loadComponent: () => import('./gems/gems-overlay.component').then((m) => m.GemsOverlayComponent) },

  // --- slot: tree ---
  { path: 'tree', loadComponent: () => import('./passive-tree/tree-overlay.component').then((m) => m.TreeOverlayComponent) },

  // --- slot: stash ---
  { path: 'stash-prices', loadComponent: () => import('./stash-prices/stash-overlay.component').then((m) => m.StashOverlayComponent) },

  // --- slot: runes ---
  { path: 'runes', loadComponent: () => import('./runes/runes-overlay.component').then((m) => m.RunesOverlayComponent) },

  {
    path: '',
    loadComponent: () => import('./shell/shell.component').then((m) => m.ShellComponent),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'campanha' },
      { path: 'campanha', loadComponent: () => import('./leveling/campaign.component').then((m) => m.CampaignComponent) },
      { path: 'atos', redirectTo: 'campanha' },
      { path: 'mapas', redirectTo: () => inject(Router).parseUrl('/regex?type=maps') },
      { path: 'guias', loadComponent: () => import('./guides/guides.component').then((m) => m.GuidesComponent) },
      { path: 'builds', loadComponent: () => import('./builds/builds.component').then((m) => m.BuildsComponent) },
      { path: 'economia', loadComponent: () => import('./economy/economy.component').then((m) => m.EconomyComponent) },
      { path: 'filtro', loadComponent: () => import('./lootfilter/lootfilter.component').then((m) => m.LootfilterComponent) },
      { path: 'upgrader', loadComponent: () => import('./upgrader/pob-builds.component').then((m) => m.PobBuildsComponent) },
      { path: 'profit', redirectTo: () => inject(Router).parseUrl('/ferramentas?tab=profit') },
      { path: 'craft', redirectTo: () => inject(Router).parseUrl('/ferramentas?tab=craft') },
      { path: 'macros-chat', redirectTo: () => inject(Router).parseUrl('/ferramentas?tab=macros') },
      // --- slot: anoints --- (Anoints is a tab inside Tools: /ferramentas?tab=anoints, see tools.component.ts)
      { path: 'ferramentas', loadComponent: () => import('./tools/tools.component').then((m) => m.ToolsComponent) },
      { path: 'regex', loadComponent: () => import('./stash-search/regex.component').then((m) => m.RegexComponent) },
      { path: 'configuracoes', loadComponent: () => import('./settings/settings.component').then((m) => m.SettingsComponent) },
    ],
  },
  { path: '**', redirectTo: 'campanha' },
];
