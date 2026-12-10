import { writeFileSync } from 'node:fs';
import { GeoCrawlerService } from '../../src/modules/georadar/crawler.service';
import { GroundedProvider, sampleFailure } from '../../src/modules/georadar/grounded-provider';
import { LiveGeoScanService } from '../../src/modules/georadar/live-scan.service';
import { startWorker } from '../../src/worker';

const marker = process.argv[2];
let providerReturned = false;
GeoCrawlerService.prototype.crawl = async () => [];
GroundedProvider.prototype.quote = () => ({ status: 'READY', reservationMicroEur: 25n, priceVersion: 'geo-test-price' });
GroundedProvider.prototype.sample = async () => {
  providerReturned = true;
  return sampleFailure('UNAVAILABLE', 'FIXTURE_PROVIDER_RESPONSE');
};

// The next claim check runs in the result transaction, after awaiting the provider.
const prototype = LiveGeoScanService.prototype as unknown as { lockClaim(...args: unknown[]): Promise<void> };
const lockClaim = prototype.lockClaim;
prototype.lockClaim = async function (...args) {
  if (providerReturned) {
    writeFileSync(marker, 'provider returned before commit');
    process.kill(process.pid, 'SIGKILL');
  }
  return lockClaim.apply(this, args);
};

void startWorker();
