import { mapStellarError, StellarErrorCode, StellarKitError } from '../../dist/index.mjs';

const mappedError = mapStellarError('account not found');
const errorCode: StellarErrorCode = mappedError.code;
const errorMessage: string = mappedError.message;
const isKitError: boolean = mappedError instanceof StellarKitError;

void errorCode;
void errorMessage;
void isKitError;
