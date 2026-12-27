# backend/papers/views.py
import hashlib
import logging
import re
import time

from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from django.core.cache import cache
from papers.models import PaperExtract
from .services import OpenAlexError, search_openalex

logger = logging.getLogger(__name__)

SEARCH_CACHE_SECONDS = 60 * 60 * 24

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def search_papers(request):
    """Search papers through OpenAlex. Answers are cached, and new searches are rate limited per user."""
    # OpenAlex reads * and ? as wildcards and refuses them with a 400
    query = re.sub(r'[*?]', ' ', request.GET.get('query', ''))
    normalized_query = ' '.join(query.lower().split())
    
    if not normalized_query:
        return Response({'error': 'Query parameter is required'}, status=400)
    
    # checked before the rate limit, which only protects the daily OpenAlex allowance
    results_key = f'paper_search_{hashlib.sha256(normalized_query.encode()).hexdigest()}'
    papers = cache.get(results_key)
    if papers is not None:
        return Response({'results': papers})
    
    # rate limiting - allow only one request per 5 seconds per user
    rate_key = f'paper_search_time_{request.user.id}'
    last_request_time = cache.get(rate_key)
    
    if last_request_time and (time.time() - last_request_time) < 5:
        return Response({
            'error': 'Rate limit exceeded. Please wait a moment before trying again.'
        }, status=429)
    
    # recorded before the call, so two searches sent at once cannot both pass
    cache.set(rate_key, time.time(), 300)
    
    try:
        papers = search_openalex(query)
    except OpenAlexError as e:
        cache.delete(rate_key)
        logger.error('OpenAlex answered with status %s', e.status)
        # never OpenAlex's own status: the frontend would read its 401 or 429 as ours
        return Response({'error': 'Paper search is unavailable right now. Please try again later.'}, status=502)
    except Exception as e:
        cache.delete(rate_key)
        # the text of a failed request can hold request details, so only the type is logged
        logger.error('Paper search failed: %s', type(e).__name__)
        return Response({'error': 'Paper search failed. Please try again.'}, status=500)
    
    cache.set(results_key, papers, SEARCH_CACHE_SECONDS)
    return Response({'results': papers})

@api_view(['POST'])
@permission_classes([IsAuthenticated])
def save_extract(request):
    """Save paper extract for authenticated user"""
    try:
        data = request.data
        user = request.user
        
        # Create new extract
        extract = PaperExtract.objects.create(
            user=user,
            title=data.get('title', ''),
            authors=data.get('authors', ''),
            publication_info=data.get('publication_info', ''),
            doi=data.get('doi'),
            link=data.get('link', ''),
            pdf_link=data.get('pdf_link', ''),
            publication_link=data.get('publication_link', ''),
            extract=data.get('extract', ''),
            page_number=data.get('page_number', ''),
            additional_info=data.get('additional_info', '')
        )
        
        return Response({
            'id': extract.id,
            'message': 'Extract saved successfully'
        }, status=201)
        
    except Exception as e:
        return Response({'error': str(e)}, status=500)

@api_view(['GET'])
@permission_classes([IsAuthenticated])
def get_user_extracts(request):
    """Get all extracts for authenticated user"""
    try:
        extracts = PaperExtract.objects.filter(user=request.user)
        
        result = []
        for extract in extracts:
            result.append({
                'id': extract.id,
                'title': extract.title,
                'authors': extract.authors,
                'publication_info': extract.publication_info,
                'doi': extract.doi,
                'link': extract.link,
                'pdf_link': extract.pdf_link,
                'publication_link': extract.publication_link,
                'extract': extract.extract,
                'page_number': extract.page_number,
                'additional_info': extract.additional_info,
                'created_at': extract.created_at
            })
            
        return Response(result)
        
    except Exception as e:
        return Response({'error': str(e)}, status=500)

@api_view(['DELETE'])
@permission_classes([IsAuthenticated])
def delete_extract(request, extract_id):
    """Delete a specific extract"""
    try:
        extract = PaperExtract.objects.get(id=extract_id, user=request.user)
        extract.delete()
        return Response({'message': 'Extract deleted successfully'})
    except PaperExtract.DoesNotExist:
        return Response({'error': 'Extract not found or not owned by user'}, status=404)
    except Exception as e:
        return Response({'error': str(e)}, status=500)