import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './web/app.config';
import { App } from './web/app';
import { markBrokenImages } from './web/ui/broken-images';

markBrokenImages(document);
bootstrapApplication(App, appConfig)
  .catch((err) => console.error(err));
