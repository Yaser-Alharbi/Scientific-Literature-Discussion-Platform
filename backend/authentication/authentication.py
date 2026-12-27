import logging

from django.contrib.auth.models import AnonymousUser
from rest_framework import authentication
from rest_framework import exceptions
from firebase_admin import auth
from .models import User

logger = logging.getLogger(__name__)

BEARER_PREFIX = 'Bearer '
# a server clock a few seconds behind Google's would otherwise reject fresh tokens as issued in the future
CLOCK_SKEW_SECONDS = 60


class SignInCheckUnavailable(exceptions.APIException):
    status_code = 503
    default_detail = 'Sign-in could not be checked. Please try again in a moment.'


def bearer_token(request):
    """The token of an `Authorization: Bearer <token>` header, or None when there is no such header."""
    header = request.META.get('HTTP_AUTHORIZATION', '')
    return header[len(BEARER_PREFIX):] if header.startswith(BEARER_PREFIX) else None


def verify_firebase_token(token):
    """Decoded claims of a Firebase ID token. Raises AuthenticationFailed when the token is invalid or expired.

    Raises SignInCheckUnavailable when Google's certificates cannot be fetched, because the token may be fine.
    """
    try:
        return auth.verify_id_token(token, clock_skew_seconds=CLOCK_SKEW_SECONDS)
    except (ValueError, auth.InvalidIdTokenError) as e:
        logger.warning('Rejected Firebase token: %s', e)
        raise exceptions.AuthenticationFailed('Invalid or expired Firebase token')
    except auth.CertificateFetchError as e:
        logger.error('Could not fetch the certificates that verify Firebase tokens: %s', e)
        raise SignInCheckUnavailable()


class FirebaseAuthentication(authentication.BaseAuthentication):
    """
    Custom authentication class for DRF that authenticates using Firebase tokens.
    """

    def authenticate(self, request):
        token = bearer_token(request)
        if token is None:
            return None

        decoded_token = verify_firebase_token(token)
        try:
            user = User.objects.get(firebase_uid=decoded_token.get('uid'))
        except User.DoesNotExist:
            logger.warning('Firebase uid %s has no Django user', decoded_token.get('uid'))
            raise exceptions.AuthenticationFailed('User is authenticated with Firebase but not registered')
        return (user, token)

    def authenticate_header(self, request):
        return 'Bearer'


class FirebaseTokenAuthentication(authentication.BaseAuthentication):
    """Verifies the Firebase token without requiring a Django user, for the register endpoint.

    request.auth holds the decoded claims; request.user stays anonymous.
    """

    def authenticate(self, request):
        token = bearer_token(request)
        if token is None:
            return None
        return (AnonymousUser(), verify_firebase_token(token))

    def authenticate_header(self, request):
        return 'Bearer'
