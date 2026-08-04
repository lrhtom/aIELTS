from rest_framework import generics, permissions
from rest_framework.response import Response
from rest_framework.views import APIView
from api.models import Feedback, SurveyResponse
from api.serializers import FeedbackSerializer, SurveySerializer

class FeedbackCreateView(generics.CreateAPIView):
    """
    Endpoint for users to submit bug reports.
    """
    queryset = Feedback.objects.all()
    serializer_class = FeedbackSerializer
    permission_classes = [permissions.IsAuthenticated]

    def perform_create(self, serializer):
        # automatically associate the logged-in user's username
        serializer.save(username=self.request.user.username)


class SurveyCreateView(generics.CreateAPIView):
    """
    Endpoint for users to submit the survey (the same user may submit more than once).
    """
    queryset = SurveyResponse.objects.all()
    serializer_class = SurveySerializer
    permission_classes = [permissions.IsAuthenticated]

    def perform_create(self, serializer):
        # Both the user FK and username are injected from the logged-in user and cannot be forged by the frontend.
        serializer.save(user=self.request.user, username=self.request.user.username)


class SurveyMineView(APIView):
    """The current user's own survey response.

    The frontend queries this when opening the survey page: if a response exists it shows the previous result
    (with a 'fill in again' option), and only renders a blank form otherwise. Repeat submissions are allowed, so the submission count is also returned.
    """
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        qs = SurveyResponse.objects.filter(user=request.user)  # Meta.ordering = ['-created_at']
        latest = qs.first()
        return Response({
            'latest': SurveySerializer(latest).data if latest else None,
            'count': qs.count(),
        })


