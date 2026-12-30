# backend/authentication/management/commands/seed_test_users.py
from datetime import timedelta

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone
from livestream.models import Room, SharedExtract
from papers.models import PaperExtract

from authentication.dev_login import TEST_USERS
from authentication.models import ResearchInterest, User

INTERESTS = [
    'Machine Learning',
    'Computer Vision',
    'Natural Language Processing',
    'Structural Biology',
    'Astrophysics',
    'Genetics',
    'Neuroscience',
    'Robotics',
    'Statistics',
    'Climate Science',
    'Public Health',
    'Materials Science',
    'Quantum Computing',
    'Human-Computer Interaction',
    'Research Methods',
]

# Real papers, checked against their DOI. The notes are our own summaries of the abstracts, not quotes.
PAPERS = [
    {
        'title': 'Attention Is All You Need',
        'authors': 'Ashish Vaswani, Noam Shazeer, Niki Parmar, Jakob Uszkoreit, Llion Jones, Aidan N. Gomez, '
                   'Lukasz Kaiser, Illia Polosukhin',
        'publication_info': 'arXiv, 2017',
        'doi': '10.48550/arXiv.1706.03762',
        'pdf_link': 'https://arxiv.org/pdf/1706.03762',
        'page_number': '1',
        'notes': [
            'Introduces the Transformer, which uses attention only and drops recurrence and convolutions.',
            'Reaches 28.4 BLEU on WMT 2014 English to German, more than 2 BLEU above the earlier best results.',
            'Also works for English constituency parsing, with both large and limited training data.',
        ],
    },
    {
        'title': 'Deep Residual Learning for Image Recognition',
        'authors': 'Kaiming He, Xiangyu Zhang, Shaoqing Ren, Jian Sun',
        'publication_info': '2016 IEEE Conference on Computer Vision and Pattern Recognition (CVPR), 2016',
        'doi': '10.1109/CVPR.2016.90',
        'pdf_link': 'https://arxiv.org/pdf/1512.03385',
        'page_number': '1',
        'notes': [
            'Layers learn a residual on top of their input, which makes very deep networks easier to optimise.',
            'The networks go up to 152 layers, 8 times deeper than VGG, and still have lower complexity.',
            'An ensemble reaches 3.57% error on the ImageNet test set and won the ILSVRC 2015 classification task.',
        ],
    },
    {
        'title': 'Optuna: A Next-generation Hyperparameter Optimization Framework',
        'authors': 'Takuya Akiba, Shotaro Sano, Toshihiko Yanase, Takeru Ohta, Masanori Koyama',
        'publication_info': 'Proceedings of the 25th ACM SIGKDD International Conference on Knowledge Discovery '
                            '& Data Mining, 2019',
        'doi': '10.1145/3292500.3330701',
        'pdf_link': 'https://arxiv.org/pdf/1907.10902',
        'page_number': '1',
        'notes': [
            'The search space is built while the program runs (define-by-run), not declared in advance.',
            'Combines efficient searching with pruning, which stops unpromising trials early.',
            'Meant to be easy to set up for small interactive experiments and for distributed computing.',
        ],
    },
    {
        'title': 'Highly accurate protein structure prediction with AlphaFold',
        'authors': 'John Jumper, Richard Evans, Alexander Pritzel, Tim Green, Michael Figurnov, Olaf Ronneberger, '
                   'Kathryn Tunyasuvunakool, Russ Bates, Augustin Žídek, Anna Potapenko et al.',
        'publication_info': 'Nature, 2021',
        'doi': '10.1038/s41586-021-03819-2',
        'pdf_link': 'https://www.nature.com/articles/s41586-021-03819-2.pdf',
        'page_number': '583',
        'notes': [
            'Predicts protein structures with atomic accuracy, even when no similar structure is known.',
            'Tested in CASP14, where it was far more accurate than the other methods.',
            'The network builds in physical and biological knowledge and uses multi-sequence alignments.',
        ],
    },
    {
        'title': 'Observation of Gravitational Waves from a Binary Black Hole Merger',
        'authors': 'B. P. Abbott, R. Abbott, T. D. Abbott, M. R. Abernathy, F. Acernese, K. Ackley, C. Adams, '
                   'T. Adams, P. Addesso, R. X. Adhikari et al.',
        'publication_info': 'Physical Review Letters, 2016',
        'doi': '10.1103/PhysRevLett.116.061102',
        'pdf_link': 'https://link.aps.org/pdf/10.1103/PhysRevLett.116.061102',
        'page_number': '1',
        'notes': [
            'Both LIGO detectors saw the same signal on 14 September 2015.',
            'Two black holes of about 36 and 29 solar masses merged into one of about 62.',
            'First direct detection of gravitational waves and first observation of a binary black hole merger.',
        ],
    },
    {
        'title': 'Why Most Published Research Findings Are False',
        'authors': 'John P. A. Ioannidis',
        'publication_info': 'PLoS Medicine, 2005',
        'doi': '10.1371/journal.pmed.0020124',
        'pdf_link': 'https://journals.plos.org/plosmedicine/article/file?id=10.1371/journal.pmed.0020124'
                    '&type=printable',
        'page_number': '1',
        'notes': [
            'Whether a finding is true depends on study power, bias and the share of true relationships in a field.',
            'Findings are less likely to be true when studies and effects are small.',
            'Flexible designs, financial interests and many competing teams also make false findings more likely.',
        ],
    },
    {
        'title': 'Deep learning',
        'authors': 'Yann LeCun, Yoshua Bengio, Geoffrey Hinton',
        'publication_info': 'Nature, 2015',
        'doi': '10.1038/nature14539',
        'pdf_link': '',
        'page_number': '436',
        'notes': [
            'Models with many layers learn representations of data at several levels of abstraction.',
            'Backpropagation shows how to change the parameters of each layer.',
            'Convolutional networks advanced images, video and audio. Recurrent networks helped with text and speech.',
        ],
    },
    {
        'title': 'A Programmable Dual-RNA–Guided DNA Endonuclease in Adaptive Bacterial Immunity',
        'authors': 'Martin Jinek, Krzysztof Chylinski, Ines Fonfara, Michael Hauer, Jennifer A. Doudna, '
                   'Emmanuelle Charpentier',
        'publication_info': 'Science, 2012',
        'doi': '10.1126/science.1225829',
        'pdf_link': '',
        'page_number': '816',
        'notes': [
            'Two RNAs, crRNA and tracrRNA, together guide the Cas9 protein to cut both strands of DNA.',
            'The HNH domain cuts the strand that matches the crRNA. The RuvC-like domain cuts the other one.',
            'The two RNAs can be joined into one, which makes Cas9 easy to aim at a chosen sequence.',
        ],
    },
]


def filled(text, length):
    return (text * (length // len(text) + 1))[:length]


# Each one is as long as its column allows, or leaves out something that most papers have
AWKWARD_EXTRACTS = [
    {
        'title': filled('A very long title about the effect of long titles on page layout, ', 500),
        'authors': 'Test Author',
        'extract': 'The title has 500 characters.',
    },
    {
        'title': filled('Pneumonoultramicroscopicsilicovolcanoconiosis', 300),
        'authors': 'Test Author',
        'extract': 'The title is one word of 300 characters.',
    },
    {
        'title': 'Paper without details',
        'extract': 'No authors, no DOI, no link and no PDF.',
    },
    {
        'title': 'Paper with a very long extract',
        'authors': 'Test Author',
        'extract': filled('This sentence repeats until the extract has 10,000 characters. ', 10000),
    },
    {
        'title': 'Paper with many authors',
        'authors': filled('José Muñoz, 李明, Søren Ågård, Владимир Иванов, محمد علي, ', 500),
        'extract': 'The author list has 500 characters in several alphabets.',
    },
    {
        'title': 'Untitled',
        'authors': 'Test Author',
        'extract': 'Search gives this title to a paper that has none.',
    },
]


def create_user(name, interests=(), **profile):
    email = f'{name}@test.example.com'
    # without a password, create_user saves one that never matches
    user = User.objects.create_user(
        email, email, firebase_uid=f'dev-{name}', auth_methods='EMAIL', password_set=False, **profile
    )
    user.research_interests.set([ResearchInterest.objects.get_or_create(name=interest)[0] for interest in interests])
    return user


def create_extracts(user, extracts):
    """Saves them one day apart, the last one today, because the extracts page sorts by the time they were saved."""
    now = timezone.now()
    for days_ago, extract in zip(range(len(extracts) - 1, -1, -1), extracts):
        saved = PaperExtract.objects.create(user=user, **extract)
        # created_at ignores a value given to create()
        PaperExtract.objects.filter(pk=saved.pk).update(created_at=now - timedelta(days=days_ago))


def create_full_user():
    user = create_user(
        'full',
        INTERESTS[:5],
        first_name='Farah',
        last_name='Full',
        institution='Example University',
        bio='I read across machine learning, biology and physics, and I host a weekly paper discussion.',
    )

    extracts = []
    for paper in PAPERS:
        link = f'https://doi.org/{paper["doi"]}'
        details = {field: value for field, value in paper.items() if field != 'notes'}
        for note in paper['notes']:
            extracts.append({
                **details,
                'link': link,
                'publication_link': link,
                'extract': note,
                'additional_info': 'My own summary, based on the abstract.',
            })
    create_extracts(user, extracts)

    # Closed the way LiveKit's "room finished" report leaves a room: no participants, everything else kept
    name = 'Weekly paper discussion'
    room = Room.objects.create(
        room_id=str(user.id),
        name=name,
        host=user,
        is_active=False,
        metadata={'title': name, 'creatorId': str(user.id)},
    )
    room.research_interests.set(user.research_interests.order_by('id')[:2])
    for extract in user.paper_extracts.all()[:2]:
        SharedExtract.objects.create(
            room=room,
            shared_by=user,
            title=extract.title,
            authors=extract.authors,
            doi=extract.doi,
            link=extract.link,
            pdf_link=extract.pdf_link,
            extract=extract.extract,
            page_number=extract.page_number,
            original_extract=extract,
        )


def create_awkward_user():
    user = create_user(
        'awkward',
        INTERESTS,
        first_name=filled('Maria Anna Sophia ', 150),
        last_name=filled('Wolfeschlegelsteinhausen', 150),
        institution=filled('Institute of Extremely Long Department Names ', 100),
        bio=filled('This sentence repeats until the bio has 5,000 characters. ', 5000),
    )
    create_extracts(user, AWKWARD_EXTRACTS)


class Command(BaseCommand):
    help = 'Creates the test users for the login page, or puts them back to their starting data.'

    @transaction.atomic
    def handle(self, *args, **options):
        if not settings.DEV_LOGIN:
            raise CommandError('Test users are off. Set DEV_LOGIN=1 in backend/.env first.')

        # also deletes their extracts, rooms and places in rooms
        User.objects.filter(firebase_uid__in=[test_user['uid'] for test_user in TEST_USERS]).delete()

        create_user('new')
        create_user(
            'empty',
            INTERESTS[:3],
            first_name='Emil',
            last_name='Empty',
            institution='Example University',
            bio='First-year PhD student, still looking for a topic.',
        )
        create_full_user()
        create_awkward_user()

        for test_user in TEST_USERS:
            self.stdout.write(f'{test_user["label"]} is ready')
