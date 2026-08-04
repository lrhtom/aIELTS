from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.exceptions import InvalidToken, TokenError
from rest_framework_simplejwt.settings import api_settings as jwt_api_settings
from django.contrib.auth import get_user_model
from api.serializers import UserRegistrationSerializer, UserSerializer
from api.core.email_service import send_verification_code, verify_code
from api.core.authentication import (
    ACCESS_COOKIE_NAME, REFRESH_COOKIE_NAME, CSRF_COOKIE_NAME,
)
from datetime import timedelta
import os
import mimetypes
import secrets
from PIL import Image
import io
import uuid
from django.utils import timezone
from django.core.files.storage import default_storage
from django.core.files.base import ContentFile
from django.conf import settings

User = get_user_model()


# Cookie lifetimes — keep in sync with simple-jwt's ACCESS_TOKEN_LIFETIME / REFRESH_TOKEN_LIFETIME.
ACCESS_COOKIE_MAX_AGE = 60 * 60          # 1 hour
REFRESH_COOKIE_MAX_AGE = 60 * 60 * 24 * 7  # 7 days


def _cookie_kwargs(httponly: bool, max_age: int) -> dict:
    """
    SameSite policy:
      - dev (DEBUG=True, plain HTTP)   → Lax + non-secure. Lax allows the cookie on
        same-site top-level navigations and the browser still sends it on XHR/fetch
        within the same registrable domain (localhost:5173 ↔ localhost:8000 count
        as same-site).
      - prod (HTTPS)                    → Lax + Secure. Strict would block links
        from external sites that should remain authenticated; Lax is the usual
        sweet spot.
    """
    is_secure = not settings.DEBUG
    return {
        'httponly': httponly,
        'secure': is_secure,
        'samesite': 'Lax',
        'max_age': max_age,
        'path': '/',
    }


def set_auth_cookies(response, *, access: str, refresh: str | None = None) -> None:
    """Attach access/refresh/csrf cookies to ``response``.

    Pass ``refresh=None`` for token-refresh responses where the refresh token
    didn't rotate (default SIMPLE_JWT setting). The CSRF token is rotated on
    every call so a stolen csrf cookie can't be replayed indefinitely.
    """
    response.set_cookie(ACCESS_COOKIE_NAME, access, **_cookie_kwargs(httponly=True, max_age=ACCESS_COOKIE_MAX_AGE))
    if refresh is not None:
        response.set_cookie(REFRESH_COOKIE_NAME, refresh, **_cookie_kwargs(httponly=True, max_age=REFRESH_COOKIE_MAX_AGE))
    response.set_cookie(
        CSRF_COOKIE_NAME, secrets.token_urlsafe(32),
        **_cookie_kwargs(httponly=False, max_age=REFRESH_COOKIE_MAX_AGE),
    )


def clear_auth_cookies(response) -> None:
    for name in (ACCESS_COOKIE_NAME, REFRESH_COOKIE_NAME, CSRF_COOKIE_NAME):
        response.delete_cookie(name, path='/')

class CustomLoginView(APIView):
    """
    Custom login view: verify the credentials, then check the ban status, then issue the JWT.
    """
    permission_classes = [AllowAny]

    def post(self, request):
        from django.contrib.auth import authenticate
        from api.core.middleware import get_client_ip
        username = request.data.get('username', '')
        password = request.data.get('password', '')

        print(f"[Login] Attempt for user: {username}")
        user = authenticate(request, username=username, password=password)

        if user is None:
            print(f"[Login] Failed: Invalid credentials for {username}")
            return Response({'error': 'INVALID_CREDENTIALS'}, status=status.HTTP_401_UNAUTHORIZED)

        print(f"[Login] Success: User {username} authenticated")

        if user.is_banned:
            return Response({'error': 'ACCOUNT_BANNED'}, status=status.HTTP_403_FORBIDDEN)

        # Rotate the token ID to enforce the single-device login limit
        user.jwt_token_id = str(uuid.uuid4())
        # A custom login flow has to maintain the last-login timestamp by hand
        user.last_login = timezone.now()
        client_ip = get_client_ip(request)
        update_fields = ['jwt_token_id', 'last_login']
        if client_ip:
            user.last_ip = client_ip
            update_fields.append('last_ip')
        user.save(update_fields=update_fields)

        refresh = RefreshToken.for_user(user)
        # Inject the token ID into the JWT payload
        refresh['jwt_token_id'] = user.jwt_token_id
        access_str = str(refresh.access_token)
        refresh_str = str(refresh)

        # Tokens are returned in the JSON body for backwards compatibility (older
        # clients still read them), but the canonical channel is now httpOnly cookies.
        response = Response({'access': access_str, 'refresh': refresh_str})
        set_auth_cookies(response, access=access_str, refresh=refresh_str)
        return response

class SendVerificationCodeView(APIView):
    """
    Send an email verification code
    """
    permission_classes = [AllowAny]

    def post(self, request):
        email = request.data.get('email', '').strip().lower()
        username = request.data.get('username', '').strip()

        if not email or not username:
            return Response({'error': 'EMAIL_AND_USERNAME_REQUIRED'}, status=status.HTTP_400_BAD_REQUEST)

        # Check whether the email or username is already registered
        if User.objects.filter(username=username).exists() or User.objects.filter(email=email).exists():
            return Response({'error': 'REGISTER_TAKEN'}, status=status.HTTP_400_BAD_REQUEST)

        success, message = send_verification_code(email, username)
        if success:
            return Response({'message': 'CODE_SENT'}, status=status.HTTP_200_OK)
        else:
            print(f"[Auth] Failed to send verification code to {email}: {message}")
            
            # On a configuration-restriction error, return 400 asking the user to check the configuration
            if "EMAIL_SERVICE_RESTRICTION" in message:
                return Response({'error': message}, status=status.HTTP_400_BAD_REQUEST)
            
            return Response({'error': message}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


class UserRegistrationView(APIView):
    """
    View handling user registration; an email verification code must be passed first.
    """
    permission_classes = [AllowAny]

    def post(self, request):
        email = request.data.get('email', '').strip().lower()
        code = request.data.get('verification_code', '').strip()

        # Verification code is only required when an email address is provided.
        # Users can register with just username + password.
        if email:
            if not code:
                return Response({'error': 'VERIFICATION_CODE_REQUIRED'}, status=status.HTTP_400_BAD_REQUEST)
            if not verify_code(email, code):
                return Response({'error': 'INVALID_CODE'}, status=status.HTTP_400_BAD_REQUEST)

        # Register once the code has been verified
        serializer = UserRegistrationSerializer(data=request.data)
        if serializer.is_valid():
            user = serializer.save()

            # An email was supplied and its code verified -> the email is verified; otherwise False
            user.is_email_verified = bool(email)
            user.jwt_token_id = str(uuid.uuid4())
            user.save(update_fields=['is_email_verified', 'jwt_token_id'])

            # Issue tokens straight after a successful registration, logging the user in automatically
            refresh = RefreshToken.for_user(user)
            refresh['jwt_token_id'] = user.jwt_token_id
            access_str = str(refresh.access_token)
            refresh_str = str(refresh)

            response = Response({
                'message': '注册成功',
                'user': UserSerializer(user).data,
                'tokens': {
                    'refresh': refresh_str,
                    'access': access_str,
                },
            }, status=status.HTTP_201_CREATED)
            set_auth_cookies(response, access=access_str, refresh=refresh_str)
            return response

        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

class UserProfileView(APIView):
    """
    View returning the current user's information.
    """
    permission_classes = [IsAuthenticated]  # A valid token is required

    def get(self, request):
        user = request.user
        serializer = UserSerializer(user)
        return Response({
            'user': serializer.data
        })

class DeleteAccountView(APIView):
    """
    Delete the current user's account - a hard delete (the user_profiles row really is removed from the database).

    Most reverse FKs on User are CASCADE, so this also removes that user's FSRS cards, notebooks,
    learning plans, AI questions, AT transaction records, cart items, writing records and so on.
    Avatars and background images uploaded to disk are cleaned up manually first, so no dangling files are left.
    """
    permission_classes = [IsAuthenticated]

    def delete(self, request):
        user = request.user

        # Clean up on-disk media before the row disappears. Skip external URLs
        # (bg_image_url is polymorphic — users can paste https:// links).
        for field in ('avatar_file', 'bg_image_url'):
            value = getattr(user, field, None)
            if value and not str(value).startswith(('http://', 'https://')):
                try:
                    if default_storage.exists(value):
                        default_storage.delete(value)
                except Exception as e:
                    print(f'[DeleteAccount] failed to delete {field}={value}: {e}')

        try:
            user.delete()
        except Exception as e:
            return Response({
                'error': 'DELETE_FAILED',
                'detail': str(e),
            }, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

        response = Response({'message': 'ACCOUNT_DELETED'}, status=status.HTTP_200_OK)
        clear_auth_cookies(response)
        return response

class AvatarUploadView(APIView):
    """
    View for uploading a user avatar.
    Only image files may be uploaded.
    """
    permission_classes = [IsAuthenticated]

    ALLOWED_IMAGE_TYPES = {
        'image/jpeg': 'jpg',
        'image/jpg': 'jpg',
        'image/png': 'png',
        'image/gif': 'gif',
        'image/webp': 'webp'
    }

    def validate_image(self, file):
        """Validate that the uploaded file is a valid image."""
        # check the file type
        file_type = mimetypes.guess_type(file.name)[0]
        if file_type not in self.ALLOWED_IMAGE_TYPES:
            return False, '不支持的文件类型，只允许上传图片文件(jpg, png, gif, webp)'

        # check the file size (5MB limit)
        max_size = 5 * 1024 * 1024  # 5MB
        if file.size > max_size:
            return False, '文件太大，最大支持 5MB'

        # try opening the image to confirm it is valid
        try:
            image = Image.open(file)
            image.verify()  # verify the image's integrity
            file.seek(0)  # reset the file pointer
            return True, '验证成功'
        except Exception:
            return False, '无效的图片文件'

    def process_image(self, image_file, user_id):
        """Process the image: resize and save"""
        try:
            # open the image
            image = Image.open(image_file)

            # Multi-frame GIFs are stored as-is: re-encoding to JPEG would keep only the first frame and lose the animation.
            # The size cap is enforced by validate_image (5MB), and the dimensions are no longer squeezed down to 400x400.
            if image.format == 'GIF' and getattr(image, 'is_animated', False):
                image_file.seek(0)
                file_uuid = uuid.uuid4().hex[:8]
                relative_path = f'avatars/user_{user_id}_{file_uuid}.gif'
                file_path = default_storage.save(relative_path, ContentFile(image_file.read()))
                return True, file_path, file_path, None

            # convert to RGB (handling PNG transparency)
            if image.mode in ('RGBA', 'LA'):
                background = Image.new('RGB', image.size, (255, 255, 255))
                background.paste(image, mask=image.split()[-1])
                image = background
            elif image.mode != 'RGB':
                image = image.convert('RGB')

            # resize the image (400x400 maximum)
            max_size = (400, 400)
            image.thumbnail(max_size, Image.Resampling.LANCZOS)

            # generate a unique filename (always with a JPEG extension)
            original_file_extension = self.ALLOWED_IMAGE_TYPES[mimetypes.guess_type(image_file.name)[0]]
            file_uuid = uuid.uuid4().hex[:8]
            filename = f'avatars/user_{user_id}_{file_uuid}.jpg'
            relative_path = f'avatars/user_{user_id}_{file_uuid}.jpg'

            # save the image: always converted to JPEG for consistency
            img_io = io.BytesIO()
            image.save(img_io, format='JPEG', quality=85)
            img_io.seek(0)

            # save to storage
            file_path = default_storage.save(relative_path, ContentFile(img_io.read()))

            # DB stores the relative media key (e.g. "avatars/user_1_ab12.jpg").
            # Frontend composes the full URL with import.meta.env.VITE_MEDIA_BASE.
            # Never bake the host origin into the DB — that value differs
            # between dev / prod and the DB is shared.
            return True, file_path, file_path, None

        except Exception as e:
            return False, None, None, f'图片处理失败: {str(e)}'

    def post(self, request):
        """Upload a new avatar."""
        try:
            if 'avatar' not in request.FILES:
                return Response({
                    'error': '请选择要上传的图片文件'
                }, status=status.HTTP_400_BAD_REQUEST)

            avatar_file = request.FILES['avatar']
            user = request.user

            # validate the image
            is_valid, message = self.validate_image(avatar_file)
            if not is_valid:
                return Response({
                    'error': message
                }, status=status.HTTP_400_BAD_REQUEST)

            # process and save the image
            success, avatar_url, avatar_file_path, error_message = self.process_image(avatar_file, user.id)
            if not success:
                return Response({
                    'error': error_message
                }, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

            # delete the old avatar file
            if user.avatar_file and default_storage.exists(user.avatar_file):
                try:
                    default_storage.delete(user.avatar_file)
                except Exception as e:
                    print(f"删除旧头像文件失败: {str(e)}")

            # update the user's avatar information
            user.avatar_url = avatar_url
            user.avatar_file = avatar_file_path
            user.save()

            return Response({
                'message': '头像上传成功',
                'avatar_url': avatar_url,
                'user': UserSerializer(user).data
            }, status=status.HTTP_200_OK)

        except Exception as e:
            return Response({
                'error': '头像上传失败',
                'detail': str(e)
            }, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

    def delete(self, request):
        """Delete the user's avatar (reverting to the default)."""
        try:
            user = request.user

            # if an avatar file exists, delete it first
            if user.avatar_file and default_storage.exists(user.avatar_file):
                try:
                    default_storage.delete(user.avatar_file)
                except Exception as e:
                    # log it but carry on
                    print(f"删除头像文件失败: {str(e)}")

            # update the user information
            user.avatar_url = None
            user.avatar_file = None
            user.save()

            return Response({
                'message': '头像已删除',
                'user': UserSerializer(user).data
            }, status=status.HTTP_200_OK)

        except Exception as e:
            return Response({
                'error': '删除头像失败',
                'detail': str(e)
            }, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


class UserSettingsView(APIView):
    """
    View for updating user settings, including the AI generation retry count and similar options.
    """
    permission_classes = [IsAuthenticated]

    def put(self, request):
        """
        Update the user settings
        Example request payload:
        {
            "ai_generation_retry_count": 5,
        }
        """
        try:
            user = request.user
            
            update_fields = ['updated_at']
            
            # handle the AI generation retry count
            if 'ai_generation_retry_count' in request.data:
                retry_count = request.data.get('ai_generation_retry_count')
                
                # validate the range: 0-10
                if not isinstance(retry_count, int) or retry_count < 0 or retry_count > 10:
                    return Response({
                        'error': 'AI生成重试次数必须是 0-10 之间的整数'
                    }, status=status.HTTP_400_BAD_REQUEST)
                
                user.ai_generation_retry_count = retry_count
                update_fields.append('ai_generation_retry_count')
                
            # handle the notebook target
            if 'target_vocab_name' in request.data:
                user.target_vocab_name = request.data.get('target_vocab_name', '')
                update_fields.append('target_vocab_name')
                
            # handle the language preference
            if 'language_preference' in request.data:
                user.language_preference = request.data.get('language_preference', 'zh')
                update_fields.append('language_preference')
                
            # handle the AI provider
            if 'ai_provider' in request.data:
                user.ai_provider = request.data.get('ai_provider', 'deepseek')
                update_fields.append('ai_provider')
                
            # handle the personal goals (the four skills plus the exam date)
            score_fields = ['target_listening', 'target_reading', 'target_writing', 'target_speaking']
            has_score_update = False
            for sf in score_fields:
                if sf in request.data:
                    val = request.data.get(sf)
                    if val is None or val == '':
                        setattr(user, sf, None)
                    else:
                        setattr(user, sf, float(val))
                    update_fields.append(sf)
                    has_score_update = True
                    
            if has_score_update:
                # recompute the total (target_score)
                scores = [getattr(user, sf) for sf in score_fields if getattr(user, sf) is not None]
                if len(scores) == 4:
                    avg = sum(scores) / 4.0
                    import math
                    frac = avg - math.floor(avg)
                    if frac < 0.25:
                        user.target_score = math.floor(avg)
                    elif frac < 0.75:
                        user.target_score = math.floor(avg) + 0.5
                    else:
                        user.target_score = math.ceil(avg)
                else:
                    user.target_score = None
                update_fields.append('target_score')
                
            if 'exam_date' in request.data:
                val = request.data.get('exam_date')
                if val is None or val == '':
                    user.exam_date = None
                else:
                    user.exam_date = val
                update_fields.append('exam_date')
            
            # save every update
            user.save(update_fields=update_fields)
            
            return Response({
                'message': '用户设置更新成功',
                'user': UserSerializer(user).data
            }, status=status.HTTP_200_OK)

        except Exception as e:
            return Response({
                'error': '更新用户设置失败',
                'detail': str(e)
            }, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


class ResetPasswordView(APIView):
    """Reset the password by username or email."""
    permission_classes = [AllowAny]

    def post(self, request):
        identifier = request.data.get('identifier', '').strip()
        new_password = request.data.get('new_password', '').strip()

        if not identifier:
            return Response({'error': '请输入用户名或邮箱'}, status=status.HTTP_400_BAD_REQUEST)
        if not new_password or len(new_password) < 6:
            return Response({'error': '新密码至少6位'}, status=status.HTTP_400_BAD_REQUEST)

        User = get_user_model()
        user = None
        if '@' in identifier:
            user = User.objects.filter(email=identifier).first()
        if not user:
            user = User.objects.filter(username=identifier).first()

        if not user:
            return Response({'error': '未找到该用户'}, status=status.HTTP_404_NOT_FOUND)

        user.set_password(new_password)
        user.save(update_fields=['password', 'updated_at'])

        return Response({'message': '密码修改成功，请用新密码登录'}, status=status.HTTP_200_OK)


class ChangeUsernameView(APIView):
    """Change the username, at a cost of 10,000 AT."""
    permission_classes = [IsAuthenticated]

    def post(self, request):
        new_username = request.data.get('new_username', '').strip()
        user = request.user

        if not new_username:
            return Response({'error': '新用户名不能为空'}, status=status.HTTP_400_BAD_REQUEST)
        if len(new_username) > 30 or len(new_username) < 2:
            return Response({'error': '用户名长度需要 2-30 个字符'}, status=status.HTTP_400_BAD_REQUEST)
        if not new_username.replace('_', '').replace('-', '').isalnum():
            return Response({'error': '用户名只能包含字母、数字、下划线和连字符'}, status=status.HTTP_400_BAD_REQUEST)
        if new_username == user.username:
            return Response({'error': '新用户名与当前用户名一致'}, status=status.HTTP_400_BAD_REQUEST)

        User = get_user_model()
        if User.objects.filter(username=new_username).exists():
            return Response({'error': '该用户名已被使用'}, status=status.HTTP_400_BAD_REQUEST)

        COST = 10_000
        if user.at_balance < COST:
            return Response({'error': f'AT 币余额不足，需要 {COST:,} AT'}, status=status.HTTP_400_BAD_REQUEST)

        from api.models import TransactionRecord
        TransactionRecord.record(user, TransactionRecord.Currency.AT_COIN, -COST, '修改用户名')
        user.username = new_username
        user.save(update_fields=['username', 'updated_at'])

        return Response({
            'message': f'用户名已修改为 {new_username}，消耗 {COST:,} AT 币',
            'username': new_username,
            'at_balance': user.at_balance,
        })


class LogoutView(APIView):
    """End the session: rotate jwt_token_id so any stolen access token is dead,
    and wipe the auth cookies on the response.

    AllowAny because logout must succeed even when the incoming cookies are
    already stale — otherwise the browser is stuck with dead cookies and the
    user thinks logout is broken. When the caller *is* authenticated we still
    rotate jwt_token_id to invalidate any other sessions.
    """
    permission_classes = [AllowAny]

    def post(self, request):
        if request.user.is_authenticated:
            user = request.user
            user.jwt_token_id = str(uuid.uuid4())
            user.save(update_fields=['jwt_token_id'])
        response = Response({'message': '已退出登录'}, status=status.HTTP_200_OK)
        clear_auth_cookies(response)
        return response


class CookieAwareTokenRefreshView(APIView):
    """Refresh the access token.

    Reads the refresh JWT from either the request body (legacy clients) or the
    httpOnly cookie (browser sessions). On success, sets a fresh access cookie
    and rotates the CSRF cookie. The refresh cookie is unchanged because
    simple-jwt's default is not to rotate refresh tokens.
    """
    permission_classes = [AllowAny]

    @staticmethod
    def _rejected(message: str, code: str):
        """401 plus clearing the cookies. Clearing is the important part: without it the browser brings this already-void
        refresh cookie back on every page load, and the user can only recover by clearing cookies by hand."""
        response = Response({'error': message, 'code': code}, status=status.HTTP_401_UNAUTHORIZED)
        clear_auth_cookies(response)
        return response

    def post(self, request):
        refresh_token = request.data.get('refresh') or request.COOKIES.get(REFRESH_COOKIE_NAME)
        if not refresh_token:
            return Response({'error': 'No refresh token'}, status=status.HTTP_400_BAD_REQUEST)

        try:
            refresh = RefreshToken(refresh_token)
        except (TokenError, InvalidToken) as e:
            return Response({'error': str(e)}, status=status.HTTP_401_UNAUTHORIZED)

        # The single-device check has to happen here too, not just signature and expiry validation.
        #
        # An issued access token carries the refresh token's jwt_token_id verbatim.
        # Once the account logs in elsewhere the jwt_token_id in the DB has changed, so validating only the signature
        # here would happily issue an access token whose signature is valid but whose token_id is stale, and return 200.
        # The frontend then believes the refresh succeeded -> retries -> is rejected 401 by SingleDeviceJWTAuthentication
        # -> refreshes again -> and so on. The user is stuck 'apparently logged in but with every request failing',
        # and never gets the signal to go to the login page (the frontend only emits auth:logout when refresh **throws**).
        # Reproduced in practice on 2026-07-28: 401 / 401 / refresh 200 / 401 / 401.
        token_id = refresh.get('jwt_token_id')
        user_id = refresh.get(jwt_api_settings.USER_ID_CLAIM)
        if not token_id or user_id is None:
            return self._rejected('会话信息不完整，请重新登录', 'token_invalidated')

        try:
            user = User.objects.only('id', 'jwt_token_id', 'is_active').get(
                **{jwt_api_settings.USER_ID_FIELD: user_id}
            )
        except User.DoesNotExist:
            return self._rejected('账号不存在，请重新登录', 'token_invalidated')

        if not user.is_active:
            return self._rejected('账号已被停用', 'account_disabled')
        if str(user.jwt_token_id) != str(token_id):
            # The same check and the same code as SingleDeviceJWTAuthentication.get_user()
            return self._rejected('该账号已在其他设备登录，请重新登录', 'token_invalidated')

        access_str = str(refresh.access_token)
        response = Response({'access': access_str}, status=status.HTTP_200_OK)
        set_auth_cookies(response, access=access_str)
        return response