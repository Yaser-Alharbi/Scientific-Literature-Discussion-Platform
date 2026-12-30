# backend/authentication/dev_login.py
"""Sign-in without a password for local testing. `manage.py seed_test_users` creates the users."""

from django.conf import settings
from django.http import Http404
from firebase_admin import auth
from rest_framework.decorators import (
    api_view,
    authentication_classes,
    permission_classes,
)
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from .models import User

TEST_USERS = [
    {'uid': 'dev-new', 'label': 'New', 'description': 'Just signed up, nothing filled in'},
    {'uid': 'dev-empty', 'label': 'Empty', 'description': 'Complete profile, no extracts and no past room'},
    {'uid': 'dev-full', 'label': 'Full', 'description': 'Complete profile, 24 extracts and a closed room'},
    {'uid': 'dev-awkward', 'label': 'Awkward', 'description': 'Very long texts, papers with missing details'},
]


@api_view(['GET'])
@authentication_classes([])  # public: an old token must not turn this into a 401
@permission_classes([AllowAny])
def list_test_users(request):
    if not settings.DEV_LOGIN:
        raise Http404
    seeded = set(User.objects.values_list('firebase_uid', flat=True))
    return Response([test_user for test_user in TEST_USERS if test_user['uid'] in seeded])


@api_view(['POST'])
@authentication_classes([])
@permission_classes([AllowAny])
def sign_in_test_user(request):
    if not settings.DEV_LOGIN:
        raise Http404
    uid = request.data.get('uid')
    # only the uids listed above, so nobody can sign in as a real person this way
    if uid not in [test_user['uid'] for test_user in TEST_USERS] or not User.objects.filter(firebase_uid=uid).exists():
        raise Http404
    return Response({'token': auth.create_custom_token(uid)})
