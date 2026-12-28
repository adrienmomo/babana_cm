import type { z } from 'zod';
import { ErrorCode } from './errors';

export * from './errors';
export * from './common';
export * from './auth';
export * from './phone';
export * from './quote';
export * from './ride';
export * from './settlement';
export * from './driver';
export * from './documents';
export * from './devices';
export * from './selfie';
export * from './wallet';
export * from './incident';
export * from './share';
export * from './history';
export * from './stops';
export * from './track';
export * from './priority';
export * from './direct';
export * from './referral';
export * from './audio';
export * from './motorcycle';
export * from './support';
export * from './training';
export * from './rideReport';
export * from './places';
export * from './trustedContacts';

import * as auth from './auth';
import * as phone from './phone';
import * as quote from './quote';
import * as ride from './ride';
import * as settlement from './settlement';
import * as driver from './driver';
import * as documents from './documents';
import * as devices from './devices';
import * as selfie from './selfie';
import * as wallet from './wallet';
import * as incident from './incident';
import * as share from './share';
import * as history from './history';
import * as priority from './priority';
import * as motorcycle from './motorcycle';
import * as support from './support';
import * as training from './training';
import * as rideReport from './rideReport';
import * as places from './places';
import * as trustedContacts from './trustedContacts';
import * as stops from './stops';
import * as track from './track';
import * as direct from './direct';
import * as referral from './referral';
import * as audio from './audio';
import * as chat from './chat';
export * from './chat';

/**
 * Codes implicitement possibles sur tout endpoint, sans être répétés dans la liste
 * d'erreurs de chaque endpoint (critère d'acceptation 4 de C-01 : le catalogue reste
 * exhaustif, ces codes en font partie au même titre que les codes spécifiques).
 *
 * - VALIDATION_ERROR et INTERNAL_ERROR : possibles partout.
 * - UNAUTHORIZED : possible partout sauf sur les endpoints publics (/auth/google, /auth/otp/request, /auth/otp/verify).
 */
export const IMPLICIT_ERRORS = ['VALIDATION_ERROR', 'INTERNAL_ERROR'] as const satisfies readonly ErrorCode[];
export const IMPLICIT_AUTHENTICATED_ERRORS = ['UNAUTHORIZED'] as const satisfies readonly ErrorCode[];

export interface HttpEndpointDescriptor {
  method: 'GET' | 'POST';
  path: string;
  requiresAuth: boolean;
  requestSchema: z.ZodTypeAny | null;
  responseSchema: z.ZodTypeAny;
  errors: readonly ErrorCode[];
  requestExample: unknown;
  responseExample: unknown;
}

/**
 * Registre unique de tous les endpoints du contrat C-01. Consommé par
 * scripts/generate-json-schema.ts pour produire dist/json-schema/, et par
 * docs/contracts/http-api.md pour rester synchronisé avec le code (D17 : le contrat est du
 * code, pas un document qu'on oublie de mettre à jour).
 */
export const HTTP_ENDPOINTS = {
  rideChat: {
    method: 'GET', path: '/api/v1/rides/{rideId}/chat', requiresAuth: true,
    requestSchema: null, responseSchema: chat.RideChatSchema,
    errors: ['RIDE_NOT_FOUND'],
    requestExample: null,
    responseExample: { messages: [], nextBefore: null, writable: true, interlocutor: 'Emmanuel' },
  },
  markRideChatRead: {
    method: 'POST', path: '/api/v1/rides/{rideId}/chat/read', requiresAuth: true,
    requestSchema: chat.MarkRideChatReadSchema, responseSchema: chat.RideChatUnreadSchema,
    errors: ['RIDE_NOT_FOUND'],
    requestExample: { through: 1 },
    responseExample: { unread: 0 },
  },
  sendRideChat: {
    method: 'POST', path: '/api/v1/rides/{rideId}/chat', requiresAuth: true,
    requestSchema: chat.SendRideChatSchema, responseSchema: chat.RideChatMessageSchema,
    errors: ['RIDE_NOT_FOUND', 'RIDE_INVALID_TRANSITION'],
    requestExample: { text: 'Je vous attends.' },
    responseExample: { id: 1, from: 'client', text: 'Je vous attends.', code: null, sentAt: '2026-12-14T14:30:00Z' },
  },
  authGoogle: {
    method: 'POST',
    path: '/api/v1/auth/google',
    requiresAuth: false,
    requestSchema: auth.GoogleAuthRequestSchema,
    responseSchema: auth.GoogleAuthResponseSchema,
    errors: auth.GoogleAuthErrors,
    requestExample: auth.googleAuthRequestExample,
    responseExample: auth.googleAuthResponseExample,
  },
  authRefresh: {
    method: 'POST',
    path: '/api/v1/auth/refresh',
    requiresAuth: true,
    requestSchema: auth.RefreshRequestSchema,
    responseSchema: auth.RefreshResponseSchema,
    errors: auth.RefreshErrors,
    requestExample: auth.refreshRequestExample,
    responseExample: auth.refreshResponseExample,
  },
  authLogout: {
    method: 'POST',
    path: '/api/v1/auth/logout',
    requiresAuth: true,
    requestSchema: auth.LogoutRequestSchema,
    responseSchema: auth.LogoutResponseSchema,
    errors: auth.LogoutErrors,
    requestExample: auth.logoutRequestExample,
    responseExample: auth.logoutResponseExample,
  },
  me: {
    method: 'GET',
    path: '/api/v1/me',
    requiresAuth: true,
    requestSchema: null,
    responseSchema: auth.MeResponseSchema,
    errors: auth.MeErrors,
    requestExample: null,
    responseExample: auth.meResponseExample,
  },
  setMyName: {
    method: 'POST',
    path: '/api/v1/me/name',
    requiresAuth: true,
    requestSchema: auth.SetMyNameRequestSchema,
    responseSchema: auth.SetMyNameResponseSchema,
    errors: auth.SetMyNameErrors,
    requestExample: auth.setMyNameRequestExample,
    responseExample: auth.setMyNameResponseExample,
  },
  setMyLanguage: {
    method: 'POST',
    path: '/api/v1/me/language',
    requiresAuth: true,
    requestSchema: auth.SetMyLanguageRequestSchema,
    responseSchema: auth.SetMyLanguageResponseSchema,
    errors: auth.SetMyLanguageErrors,
    requestExample: auth.setMyLanguageRequestExample,
    responseExample: auth.setMyLanguageResponseExample,
  },
  setMyPhoto: {
    method: 'POST',
    path: '/api/v1/me/photo',
    requiresAuth: true,
    // multipart/form-data (fichier + contentType), comme uploadDriverSelfie.
    requestSchema: null,
    responseSchema: auth.SetMyPhotoResponseSchema,
    errors: auth.SetMyPhotoErrors,
    requestExample: null,
    responseExample: auth.setMyPhotoResponseExample,
  },
  deleteMyAccount: {
    method: 'POST',
    path: '/api/v1/me/delete-account',
    requiresAuth: true,
    requestSchema: null,
    responseSchema: auth.DeleteMyAccountResponseSchema,
    errors: auth.DeleteMyAccountErrors,
    requestExample: null,
    responseExample: auth.deleteMyAccountResponseExample,
  },
  authOtpRequest: {
    method: 'POST',
    path: '/api/v1/auth/otp/request',
    requiresAuth: false,
    requestSchema: phone.OtpRequestRequestSchema,
    responseSchema: phone.OtpRequestResponseSchema,
    errors: phone.OtpRequestErrors,
    requestExample: phone.otpRequestRequestExample,
    responseExample: phone.otpRequestResponseExample,
  },
  authOtpVerify: {
    method: 'POST',
    path: '/api/v1/auth/otp/verify',
    requiresAuth: false,
    requestSchema: phone.OtpVerifyRequestSchema,
    responseSchema: phone.OtpVerifyResponseSchema,
    errors: phone.OtpVerifyErrors,
    requestExample: phone.otpVerifyRequestExample,
    responseExample: phone.otpVerifyResponseExample,
  },
  quote: {
    method: 'POST',
    path: '/api/v1/quote',
    requiresAuth: true,
    requestSchema: quote.QuoteRequestSchema,
    responseSchema: quote.QuoteResponseSchema,
    errors: quote.QuoteErrors,
    requestExample: quote.quoteRequestExample,
    responseExample: quote.quoteResponseExample,
  },
  createRide: {
    method: 'POST',
    path: '/api/v1/rides',
    requiresAuth: true,
    requestSchema: ride.CreateRideRequestSchema,
    responseSchema: ride.CreateRideResponseSchema,
    errors: ride.CreateRideErrors,
    requestExample: ride.createRideRequestExample,
    responseExample: ride.createRideResponseExample,
  },
  dispatchRide: {
    method: 'POST',
    path: '/api/v1/rides/{id}/dispatch',
    requiresAuth: true,
    requestSchema: ride.DispatchRideRequestSchema,
    responseSchema: ride.DispatchRideResponseSchema,
    errors: ride.DispatchRideErrors,
    requestExample: ride.dispatchRideRequestExample,
    responseExample: ride.dispatchRideResponseExample,
  },
  startRide: {
    method: 'POST',
    path: '/api/v1/rides/{id}/start',
    requiresAuth: true,
    requestSchema: ride.StartRideRequestSchema,
    responseSchema: ride.StartRideResponseSchema,
    errors: ride.StartRideErrors,
    requestExample: ride.startRideRequestExample,
    responseExample: ride.startRideResponseExample,
  },
  driverArrived: {
    method: 'POST',
    path: '/api/v1/rides/{id}/arrived',
    requiresAuth: true,
    requestSchema: ride.DriverArrivedRequestSchema,
    responseSchema: ride.DriverArrivedResponseSchema,
    errors: ride.DriverArrivedErrors,
    requestExample: ride.driverArrivedRequestExample,
    responseExample: ride.driverArrivedResponseExample,
  },
  completeRide: {
    method: 'POST',
    path: '/api/v1/rides/{id}/complete',
    requiresAuth: true,
    requestSchema: ride.CompleteRideRequestSchema,
    responseSchema: ride.CompleteRideResponseSchema,
    errors: ride.CompleteRideErrors,
    requestExample: ride.completeRideRequestExample,
    responseExample: ride.completeRideResponseExample,
  },
  settleRide: {
    method: 'POST',
    path: '/api/v1/rides/{id}/settle',
    requiresAuth: true,
    requestSchema: settlement.SettleRideRequestSchema,
    responseSchema: settlement.SettleRideResponseSchema,
    errors: settlement.SettleRideErrors,
    requestExample: settlement.settleRideRequestExample,
    responseExample: settlement.settleRideResponseExample,
  },
  cancelRide: {
    method: 'POST',
    path: '/api/v1/rides/{id}/cancel',
    requiresAuth: true,
    requestSchema: ride.CancelRideRequestSchema,
    responseSchema: ride.CancelRideResponseSchema,
    errors: ride.CancelRideErrors,
    requestExample: ride.cancelRideRequestExample,
    responseExample: ride.cancelRideResponseExample,
  },
  rideStops: {
    method: 'GET',
    path: '/api/v1/rides/{id}/stops',
    requiresAuth: true,
    requestSchema: stops.RideStopsRequestSchema,
    responseSchema: stops.RideStopsResponseSchema,
    errors: stops.RideStopsErrors,
    requestExample: stops.rideStopsRequestExample,
    responseExample: stops.rideStopsResponseExample,
  },
  quoteAddedStop: {
    method: 'POST',
    path: '/api/v1/rides/{id}/stops/quote',
    requiresAuth: true,
    requestSchema: stops.QuoteAddedStopRequestSchema,
    responseSchema: stops.QuoteAddedStopResponseSchema,
    errors: stops.QuoteAddedStopErrors,
    requestExample: stops.quoteAddedStopRequestExample,
    responseExample: stops.quoteAddedStopResponseExample,
  },
  confirmAddedStop: {
    method: 'POST',
    path: '/api/v1/rides/{id}/stops',
    requiresAuth: true,
    requestSchema: stops.ConfirmAddedStopRequestSchema,
    responseSchema: stops.RideWithStopsResponseSchema,
    errors: stops.ConfirmAddedStopErrors,
    requestExample: stops.confirmAddedStopRequestExample,
    responseExample: stops.rideWithStopsResponseExample,
  },
  stopArrived: {
    method: 'POST',
    path: '/api/v1/rides/{id}/stops/arrived',
    requiresAuth: true,
    requestSchema: stops.StopArrivedRequestSchema,
    responseSchema: stops.RideWithStopsResponseSchema,
    errors: stops.DriverStopEventErrors,
    requestExample: stops.stopArrivedRequestExample,
    responseExample: stops.rideWithStopsResponseExample,
  },
  stopDeparted: {
    method: 'POST',
    path: '/api/v1/rides/{id}/stops/departed',
    requiresAuth: true,
    requestSchema: stops.StopDepartedRequestSchema,
    responseSchema: stops.RideWithStopsResponseSchema,
    errors: stops.DriverStopEventErrors,
    requestExample: stops.stopDepartedRequestExample,
    responseExample: stops.rideWithStopsResponseExample,
  },
  stopUnplanned: {
    method: 'POST',
    path: '/api/v1/rides/{id}/stops/unplanned',
    requiresAuth: true,
    requestSchema: stops.StopUnplannedRequestSchema,
    responseSchema: stops.RideWithStopsResponseSchema,
    errors: stops.DriverStopEventErrors,
    requestExample: stops.stopUnplannedRequestExample,
    responseExample: stops.rideWithStopsResponseExample,
  },
  uploadRideTrack: {
    method: 'POST',
    path: '/api/v1/rides/{id}/track',
    requiresAuth: true,
    requestSchema: track.UploadRideTrackRequestSchema,
    responseSchema: track.UploadRideTrackResponseSchema,
    errors: track.UploadRideTrackErrors,
    requestExample: track.uploadRideTrackRequestExample,
    responseExample: track.uploadRideTrackResponseExample,
  },
  rateRide: {
    method: 'POST',
    path: '/api/v1/rides/{id}/rate',
    requiresAuth: true,
    requestSchema: ride.RateRideRequestSchema,
    responseSchema: ride.RateRideResponseSchema,
    errors: ride.RateRideErrors,
    requestExample: ride.rateRideRequestExample,
    responseExample: ride.rateRideResponseExample,
  },
  rateClient: {
    method: 'POST',
    path: '/api/v1/rides/{id}/client-rating',
    requiresAuth: true,
    requestSchema: ride.RateClientRequestSchema,
    responseSchema: ride.RateClientResponseSchema,
    errors: ride.RateClientErrors,
    requestExample: ride.rateClientRequestExample,
    responseExample: ride.rateClientResponseExample,
  },
  ridePassenger: {
    method: 'GET',
    path: '/api/v1/rides/{id}/passenger',
    requiresAuth: true,
    requestSchema: null,
    responseSchema: ride.RidePassengerResponseSchema,
    errors: ride.RideClientPhotoErrors,
    requestExample: null,
    responseExample: { name: 'Awa', phone: '+237690000001' },
  },
  rideClientPhoto: {
    method: 'GET',
    path: '/api/v1/rides/{id}/client-photo',
    requiresAuth: true,
    requestSchema: null,
    responseSchema: ride.RideClientPhotoResponseSchema,
    errors: ride.RideClientPhotoErrors,
    requestExample: null,
    responseExample: ride.rideClientPhotoResponseExample,
  },
  directQuote: {
    method: 'POST',
    path: '/api/v1/drivers/me/direct/quote',
    requiresAuth: true,
    requestSchema: direct.DirectQuoteRequestSchema,
    responseSchema: direct.DirectQuoteResponseSchema,
    errors: direct.DirectQuoteErrors,
    requestExample: direct.directQuoteRequestExample,
    responseExample: direct.directQuoteResponseExample,
  },
  createDirectRide: {
    method: 'POST',
    path: '/api/v1/drivers/me/direct/rides',
    requiresAuth: true,
    requestSchema: direct.CreateDirectRideRequestSchema,
    responseSchema: direct.CreateDirectRideResponseSchema,
    errors: direct.CreateDirectRideErrors,
    requestExample: direct.createDirectRideRequestExample,
    responseExample: direct.createDirectRideResponseExample,
  },
  getAvailability: {
    method: 'GET',
    path: '/api/v1/drivers/me/availability',
    requiresAuth: true,
    requestSchema: null,
    responseSchema: driver.GetAvailabilityResponseSchema,
    errors: driver.GetAvailabilityErrors,
    requestExample: null,
    responseExample: driver.getAvailabilityResponseExample,
  },
  setAvailability: {
    method: 'POST',
    path: '/api/v1/drivers/me/availability',
    requiresAuth: true,
    requestSchema: driver.SetAvailabilityRequestSchema,
    responseSchema: driver.SetAvailabilityResponseSchema,
    errors: driver.SetAvailabilityErrors,
    requestExample: driver.setAvailabilityRequestExample,
    responseExample: driver.setAvailabilityResponseExample,
  },
  driverActivityRides: {
    method: 'GET',
    path: '/api/v1/drivers/me/activity/rides',
    requiresAuth: true,
    requestSchema: settlement.ActivityRidesQuerySchema,
    responseSchema: settlement.DriverActivityRidesResponseSchema,
    errors: settlement.DriverActivityRidesErrors,
    requestExample: settlement.activityRidesRequestExample,
    responseExample: settlement.driverActivityRidesResponseExample,
  },
  driverActivity: {
    method: 'GET',
    path: '/api/v1/drivers/me/activity',
    requiresAuth: true,
    requestSchema: null,
    responseSchema: settlement.DriverActivityResponseSchema,
    errors: settlement.DriverActivityErrors,
    requestExample: null,
    responseExample: settlement.driverActivityResponseExample,
  },
  uploadDriverDocument: {
    method: 'POST',
    path: '/api/v1/driver/documents',
    requiresAuth: true,
    // multipart/form-data (fichier + champs), pas un corps JSON -- voir documents.ts.
    // UploadDriverDocumentFieldsSchema décrit les champs hors fichier, à part.
    requestSchema: null,
    responseSchema: documents.UploadDriverDocumentResponseSchema,
    errors: documents.UploadDriverDocumentErrors,
    // Corps multipart, pas JSON : requestSchema est null (comme un GET sans body),
    // donc requestExample l'est aussi -- UploadDriverDocumentFieldsSchema/
    // uploadDriverDocumentFieldsExample restent exportés depuis documents.ts pour l'app, mais
    // hors de ce registre générique qui suppose un corps JSON pur.
    requestExample: null,
    responseExample: documents.uploadDriverDocumentResponseExample,
  },
  driverWallet: {
    method: 'GET',
    path: '/api/v1/drivers/me/wallet',
    requiresAuth: true,
    requestSchema: null,
    responseSchema: wallet.DriverWalletResponseSchema,
    errors: wallet.DriverWalletErrors,
    requestExample: null,
    responseExample: wallet.driverWalletResponseExample,
  },
  createWalletRequest: {
    method: 'POST',
    path: '/api/v1/drivers/me/wallet/requests',
    requiresAuth: true,
    requestSchema: wallet.CreateWalletRequestRequestSchema,
    responseSchema: wallet.DriverWalletResponseSchema,
    errors: wallet.CreateWalletRequestErrors,
    requestExample: wallet.createWalletRequestRequestExample,
    responseExample: wallet.driverWalletResponseExample,
  },
  driverSelfie: {
    method: 'GET',
    path: '/api/v1/drivers/me/selfie',
    requiresAuth: true,
    requestSchema: null,
    responseSchema: selfie.GetDriverSelfieResponseSchema,
    errors: selfie.GetDriverSelfieErrors,
    requestExample: null,
    responseExample: selfie.driverSelfieStatusExample,
  },
  uploadDriverAudioRecording: {
    method: 'POST',
    path: '/api/v1/drivers/me/audio-recordings',
    requiresAuth: true,
    // multipart/form-data (fichier + champs), comme uploadDriverSelfie.
    requestSchema: null,
    responseSchema: audio.UploadDriverAudioRecordingResponseSchema,
    errors: audio.UploadDriverAudioRecordingErrors,
    requestExample: null,
    responseExample: audio.uploadDriverAudioRecordingResponseExample,
  },
  uploadDriverSelfie: {
    method: 'POST',
    path: '/api/v1/drivers/me/selfie',
    requiresAuth: true,
    // multipart/form-data (fichier + contentType), comme uploadDriverDocument.
    requestSchema: null,
    responseSchema: selfie.UploadDriverSelfieResponseSchema,
    errors: selfie.UploadDriverSelfieErrors,
    requestExample: null,
    responseExample: selfie.driverSelfieStatusExample,
  },
  listDriverDocuments: {
    method: 'GET',
    path: '/api/v1/driver/documents',
    requiresAuth: true,
    requestSchema: null,
    responseSchema: documents.ListDriverDocumentsResponseSchema,
    errors: documents.ListDriverDocumentsErrors,
    requestExample: null,
    responseExample: documents.listDriverDocumentsResponseExample,
  },
  registerDeviceToken: {
    method: 'POST',
    path: '/api/v1/devices',
    requiresAuth: true,
    requestSchema: devices.RegisterDeviceTokenRequestSchema,
    responseSchema: devices.RegisterDeviceTokenResponseSchema,
    errors: devices.RegisterDeviceTokenErrors,
    requestExample: devices.registerDeviceTokenRequestExample,
    responseExample: devices.registerDeviceTokenResponseExample,
  },
  deactivateDeviceToken: {
    method: 'POST',
    path: '/api/v1/devices/deactivate',
    requiresAuth: true,
    requestSchema: devices.DeactivateDeviceTokenRequestSchema,
    responseSchema: devices.DeactivateDeviceTokenResponseSchema,
    errors: devices.DeactivateDeviceTokenErrors,
    requestExample: devices.deactivateDeviceTokenRequestExample,
    responseExample: devices.deactivateDeviceTokenResponseExample,
  },
  driverDocumentSignedUrl: {
    method: 'GET',
    path: '/api/v1/driver/documents/{id}/url',
    requiresAuth: true,
    requestSchema: null,
    responseSchema: documents.DriverDocumentSignedUrlResponseSchema,
    errors: documents.DriverDocumentSignedUrlErrors,
    requestExample: null,
    responseExample: documents.driverDocumentSignedUrlResponseExample,
  },
  triggerIncident: {
    method: 'POST',
    path: '/api/v1/rides/{id}/incidents',
    requiresAuth: true,
    requestSchema: incident.TriggerIncidentRequestSchema,
    responseSchema: incident.TriggerIncidentResponseSchema,
    errors: incident.TriggerIncidentErrors,
    requestExample: incident.triggerIncidentRequestExample,
    responseExample: incident.triggerIncidentResponseExample,
  },
  rideHistory: {
    method: 'GET',
    path: '/api/v1/rides',
    requiresAuth: true,
    requestSchema: history.RideHistoryQuerySchema,
    responseSchema: history.RideHistoryResponseSchema,
    errors: history.RideHistoryErrors,
    requestExample: history.rideHistoryRequestExample,
    responseExample: history.rideHistoryResponseExample,
  },
  driverRideHistory: {
    method: 'GET',
    path: '/api/v1/drivers/me/rides',
    requiresAuth: true,
    requestSchema: history.RideHistoryQuerySchema,
    responseSchema: history.DriverRideHistoryResponseSchema,
    errors: history.DriverRideHistoryErrors,
    requestExample: history.driverRideHistoryRequestExample,
    responseExample: history.driverRideHistoryResponseExample,
  },
  driverRidePointsLog: {
    method: 'GET',
    path: '/api/v1/drivers/me/priority/ride-points',
    requiresAuth: true,
    requestSchema: priority.RidePointsLogQuerySchema,
    responseSchema: priority.RidePointsLogResponseSchema,
    errors: priority.RidePointsLogErrors,
    requestExample: priority.driverRidePointsLogRequestExample,
    responseExample: priority.driverRidePointsLogResponseExample,
  },
  driverStarPoints: {
    method: 'GET',
    path: '/api/v1/drivers/me/priority/stars',
    requiresAuth: true,
    requestSchema: null,
    responseSchema: priority.StarPointsResponseSchema,
    errors: priority.StarPointsErrors,
    requestExample: null,
    responseExample: priority.driverStarPointsResponseExample,
  },
  clientPlaces: {
    method: 'GET',
    path: '/api/v1/me/places',
    requiresAuth: true,
    requestSchema: null,
    responseSchema: places.ClientPlacesResponseSchema,
    errors: places.ClientPlacesErrors,
    requestExample: null,
    responseExample: places.clientPlacesResponseExample,
  },
  saveClientPlace: {
    method: 'POST',
    path: '/api/v1/me/places',
    requiresAuth: true,
    requestSchema: places.SaveClientPlaceRequestSchema,
    responseSchema: places.SaveClientPlaceResponseSchema,
    errors: places.SaveClientPlaceErrors,
    requestExample: places.saveClientPlaceRequestExample,
    responseExample: places.saveClientPlaceResponseExample,
  },
  deleteClientPlace: {
    // Le catalogue ne connaît que GET et POST (comme le client HTTP) : l'effacement est un POST.
    method: 'POST',
    path: '/api/v1/me/places/{id}/delete',
    requiresAuth: true,
    requestSchema: null,
    responseSchema: places.ClientPlacesResponseSchema,
    errors: places.DeleteClientPlaceErrors,
    requestExample: null,
    responseExample: places.clientPlacesResponseExample,
  },
  trustedContacts: {
    method: 'GET',
    path: '/api/v1/me/trusted-contacts',
    requiresAuth: true,
    requestSchema: null,
    responseSchema: trustedContacts.TrustedContactsResponseSchema,
    errors: trustedContacts.TrustedContactsErrors,
    requestExample: null,
    responseExample: trustedContacts.trustedContactsResponseExample,
  },
  addTrustedContact: {
    method: 'POST',
    path: '/api/v1/me/trusted-contacts',
    requiresAuth: true,
    requestSchema: trustedContacts.AddTrustedContactRequestSchema,
    responseSchema: trustedContacts.AddTrustedContactResponseSchema,
    errors: trustedContacts.AddTrustedContactErrors,
    requestExample: trustedContacts.addTrustedContactRequestExample,
    responseExample: trustedContacts.addTrustedContactResponseExample,
  },
  deleteTrustedContact: {
    // Comme deleteClientPlace : le catalogue ne connaît que GET et POST.
    method: 'POST',
    path: '/api/v1/me/trusted-contacts/{id}/delete',
    requiresAuth: true,
    requestSchema: null,
    responseSchema: trustedContacts.TrustedContactsResponseSchema,
    errors: trustedContacts.DeleteTrustedContactErrors,
    requestExample: null,
    responseExample: trustedContacts.trustedContactsResponseExample,
  },
  reportRideProblem: {
    method: 'POST',
    path: '/api/v1/rides/{id}/reports',
    requiresAuth: true,
    requestSchema: rideReport.ReportRideProblemRequestSchema,
    responseSchema: rideReport.ReportRideProblemResponseSchema,
    errors: rideReport.ReportRideProblemErrors,
    requestExample: rideReport.reportRideProblemRequestExample,
    responseExample: rideReport.reportRideProblemResponseExample,
  },
  support: {
    method: 'GET',
    path: '/api/v1/support',
    requiresAuth: true,
    requestSchema: null,
    responseSchema: support.SupportResponseSchema,
    errors: support.SupportErrors,
    requestExample: null,
    responseExample: support.supportResponseExample,
  },
  training: {
    method: 'GET',
    path: '/api/v1/drivers/me/training',
    requiresAuth: true,
    requestSchema: null,
    responseSchema: training.TrainingResponseSchema,
    errors: training.TrainingErrors,
    requestExample: null,
    responseExample: training.trainingResponseExample,
  },
  markTrainingRead: {
    method: 'POST',
    path: '/api/v1/drivers/me/training/{id}/read',
    requiresAuth: true,
    requestSchema: null,
    responseSchema: training.MarkTrainingReadResponseSchema,
    errors: training.MarkTrainingReadErrors,
    requestExample: null,
    responseExample: training.markTrainingReadResponseExample,
  },
  myMotorcycle: {
    method: 'GET',
    path: '/api/v1/drivers/me/motorcycle',
    requiresAuth: true,
    requestSchema: null,
    responseSchema: motorcycle.MyMotorcycleResponseSchema,
    errors: motorcycle.MyMotorcycleErrors,
    requestExample: null,
    responseExample: motorcycle.myMotorcycleResponseExample,
  },
  reportMotorcycleProblem: {
    method: 'POST',
    path: '/api/v1/drivers/me/motorcycle/reports',
    requiresAuth: true,
    requestSchema: motorcycle.ReportMotorcycleProblemRequestSchema,
    responseSchema: motorcycle.ReportMotorcycleProblemResponseSchema,
    errors: motorcycle.ReportMotorcycleProblemErrors,
    requestExample: motorcycle.reportMotorcycleProblemRequestExample,
    responseExample: motorcycle.reportMotorcycleProblemResponseExample,
  },
  rideOutcome: {
    method: 'GET',
    path: '/api/v1/rides/{id}/outcome',
    requiresAuth: true,
    requestSchema: null,
    responseSchema: ride.RideOutcomeResponseSchema,
    errors: ride.RideOutcomeErrors,
    requestExample: null,
    responseExample: ride.rideOutcomeResponseExample,
  },
  rideInvoice: {
    method: 'GET',
    path: '/api/v1/rides/{id}/invoice',
    requiresAuth: true,
    requestSchema: null,
    responseSchema: history.RideInvoiceResponseSchema,
    errors: history.RideInvoiceErrors,
    requestExample: null,
    responseExample: history.rideInvoiceResponseExample,
  },
  sendInvoiceEmail: {
    method: 'POST',
    path: '/api/v1/rides/{id}/invoice/email',
    requiresAuth: true,
    requestSchema: null,
    responseSchema: history.SendInvoiceEmailResponseSchema,
    errors: history.SendInvoiceEmailErrors,
    requestExample: null,
    responseExample: history.sendInvoiceEmailResponseExample,
  },
  createRideShare: {
    method: 'POST',
    path: '/api/v1/rides/{id}/share',
    requiresAuth: true,
    requestSchema: null,
    responseSchema: share.CreateRideShareResponseSchema,
    errors: share.CreateRideShareErrors,
    requestExample: null,
    responseExample: share.createRideShareResponseExample,
  },
  revokeRideShare: {
    method: 'POST',
    path: '/api/v1/rides/{id}/share/revoke',
    requiresAuth: true,
    requestSchema: null,
    responseSchema: share.RevokeRideShareResponseSchema,
    errors: share.RevokeRideShareErrors,
    requestExample: null,
    responseExample: share.revokeRideShareResponseExample,
  },
  driverReferral: {
    method: 'GET',
    path: '/api/v1/drivers/me/referral',
    requiresAuth: true,
    requestSchema: null,
    responseSchema: referral.DriverReferralResponseSchema,
    errors: referral.DriverReferralErrors,
    requestExample: null,
    responseExample: referral.driverReferralResponseExample,
  },
  clientReferral: {
    method: 'GET',
    path: '/api/v1/clients/me/referral',
    requiresAuth: true,
    requestSchema: null,
    responseSchema: referral.ClientReferralResponseSchema,
    errors: referral.ClientReferralErrors,
    requestExample: null,
    responseExample: referral.clientReferralResponseExample,
  },
  applyReferralCode: {
    method: 'POST',
    path: '/api/v1/clients/me/referral',
    requiresAuth: true,
    requestSchema: referral.ApplyReferralCodeRequestSchema,
    responseSchema: referral.ClientReferralResponseSchema,
    errors: referral.ApplyReferralCodeErrors,
    requestExample: referral.applyReferralCodeRequestExample,
    responseExample: referral.applyReferralCodeResponseExample,
  },
} satisfies Record<string, HttpEndpointDescriptor>;
