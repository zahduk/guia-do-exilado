import { inject } from '@angular/core';
import { Router, Routes } from '@angular/router';

export const routes: Routes = [
  { path: 'macros', loadComponent: () => import('./macros/macro-menu.component').then((m) => m.MacroMenuComponent) },
  { path: 'regex-quick', loadComponent: () => import('./quick-regex/quick-regex.component').then((m) => m.QuickRegexComponent) },
  { path: 'price', loadComponent: () => import('./price/price-check.component').then((m) => m.PriceCheckComponent) },
  { path: 'price-tip', loadComponent: () => import('./price/price-tip.component').then((m) => m.PriceTipComponent) },
  { path: 'item', loadComponent: () => import('./item/item-info.component').then((m) => m.ItemInfoComponent) },
  { path: 'widget/alarm', loadComponent: () => import('./widgets/widget-alarm.component').then((m) => m.WidgetAlarmComponent) },
  { path: 'widget/note', loadComponent: () => import('./widgets/widget-note.component').then((m) => m.WidgetNoteComponent) },
  { path: 'hud', loadComponent: () => import('./hud/hud.component').then((m) => m.HudComponent) },
  {
    path: '',
    loadComponent: () => import('./shell/shell.component').then((m) => m.ShellComponent),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'campanha' },
      { path: 'campanha', loadComponent: () => import('./pages/campaign/campaign.component').then((m) => m.CampaignComponent) },
      { path: 'atos', redirectTo: 'campanha' },
      { path: 'mapas', loadComponent: () => import('./pages/maps/maps.component').then((m) => m.MapsComponent) },
      { path: 'guias', loadComponent: () => import('./pages/guides/guides.component').then((m) => m.GuidesComponent) },
      { path: 'builds', loadComponent: () => import('./pages/builds/builds.component').then((m) => m.BuildsComponent) },
      { path: 'economia', loadComponent: () => import('./pages/economy/economy.component').then((m) => m.EconomyComponent) },
      // Profit Calculator, Craft e Macros agora ficam dentro de Ferramentas.
      { path: 'profit', redirectTo: () => inject(Router).parseUrl('/ferramentas?tab=profit') },
      { path: 'craft', redirectTo: () => inject(Router).parseUrl('/ferramentas?tab=craft') },
      { path: 'macros-chat', redirectTo: () => inject(Router).parseUrl('/ferramentas?tab=macros') },
      { path: 'ferramentas', loadComponent: () => import('./pages/tools/tools.component').then((m) => m.ToolsComponent) },
      { path: 'build', loadComponent: () => import('./pages/build/build.component').then((m) => m.BuildComponent) },
      { path: 'regex', loadComponent: () => import('./pages/regex/regex.component').then((m) => m.RegexComponent) },
      { path: 'configuracoes', loadComponent: () => import('./pages/settings/settings.component').then((m) => m.SettingsComponent) },
    ],
  },
  { path: '**', redirectTo: 'campanha' },
];
