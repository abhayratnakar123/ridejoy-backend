import { SetMetadata } from '@nestjs/common';

export const DISALLOW_COHOST_KEY = 'disallowCoHost';
export const DisallowCoHost = () => SetMetadata(DISALLOW_COHOST_KEY, true);
